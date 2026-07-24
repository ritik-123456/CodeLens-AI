const { GoogleGenAI } = require("@google/genai");

const ai = new GoogleGenAI({ apiKey: process.env.GOOGLE_GEMINI_KEY });

/**
 * Helper to clean and parse JSON response from LLM
 */
function parseJSONFromText(text) {
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch (e) {
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (jsonMatch && jsonMatch[1]) {
      try {
        return JSON.parse(jsonMatch[1]);
      } catch (err2) {
        console.warn('Failed to parse extracted JSON block:', err2.message);
      }
    }

    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(text.substring(firstBrace, lastBrace + 1));
      } catch (err3) {
        console.warn('Failed to parse substring JSON:', err3.message);
      }
    }

    return null;
  }
}

/**
 * Generate free-form unstructured AI content
 */
async function generateContent(prompt) {
  const candidateModels = ["gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-latest"];
  let lastError = null;

  for (const model of candidateModels) {
    try {
      const result = await ai.models.generateContent({
        model: model,
        contents: prompt,
        config: {
          systemInstruction: `
            You are a principal software engineer and expert code reviewer.
            Analyze code changes and provide clear, actionable Pull Request reviews.
          `
        }
      });
      return result.text;
    } catch (err) {
      console.warn(`[AI Service] generateContent failed with model ${model}: ${err.message}. Trying fallback...`);
      lastError = err;
    }
  }

  throw new Error(`AI generation failed after trying all candidate models. Last error: ${lastError ? lastError.message : 'Unknown'}`);
}

const fileReviewSchema = {
  type: "object",
  properties: {
    fileSummary: { 
      type: "string", 
      description: "Concise summary of changes and overall code quality for this file." 
    },
    comments: {
      type: "array",
      description: "List of code review findings or comments found in the file.",
      items: {
        type: "object",
        properties: {
          filename: { type: "string", description: "Name of the file under review." },
          lineNumber: { type: "integer", description: "The 1-indexed line number where the issue exists." },
          severity: { 
            type: "string", 
            enum: ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"],
            description: "Severity of the issue." 
          },
          category: { 
            type: "string", 
            enum: ["Security", "Bug", "Performance", "Quality", "Maintainability"],
            description: "Category of the issue." 
          },
          message: { type: "string", description: "Clear explanation of the issue found in the code." },
          suggestion: { type: "string", description: "Actionable recommendation or fix." },
          improvedCode: { type: "string", description: "The corrected or improved code block." }
        },
        required: ["filename", "lineNumber", "severity", "category", "message", "suggestion"]
      }
    }
  },
  required: ["fileSummary", "comments"]
};

/**
 * Generate structured AI content using schema constraints
 */
async function generateStructuredContent(prompt, schema) {
  const candidateModels = ["gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-latest"];
  let lastError = null;

  for (const model of candidateModels) {
    try {
      const result = await ai.models.generateContent({
        model: model,
        contents: prompt,
        config: {
          systemInstruction: `
            You are a principal software engineer and expert code reviewer.
            Analyze code changes and provide clear, actionable Pull Request reviews.
          `,
          responseMimeType: "application/json",
          responseJsonSchema: schema
        }
      });
      return result.text;
    } catch (err) {
      console.warn(`[AI Service] generateStructuredContent failed with model ${model}: ${err.message}. Trying fallback...`);
      lastError = err;
    }
  }

  throw new Error(`Structured AI generation failed after trying all candidate models. Last error: ${lastError ? lastError.message : 'Unknown'}`);
}

/**
 * Review a single file independently to prevent context overflow & scale cleanly
 */
async function reviewSingleFile(repoName, prNumber, prTitle, fileData) {
  const { filename, status, additions, deletions, diff, language, content } = fileData;

  const prompt = `
You are a senior software engineer performing a GitHub Pull Request code review on the file "${filename}" in repository "${repoName}", PR #${prNumber} ("${prTitle}").

=== FILE METADATA ===
Filename: ${filename}
Language: ${language || 'Auto'}
Status: ${status || 'modified'} (+${additions || 0} -${deletions || 0})

=== UNIFIED DIFF (PATCH) ===
\`\`\`diff
${diff || '[No diff patch available]'}
\`\`\`

=== FULL FILE CONTENT CONTEXT (SNIPPET) ===
\`\`\`
${content ? content.substring(0, 3000) : '[Full content unavailable]'}
\`\`\`

Perform a comprehensive Pull Request review of this file. Analyze for:
1. 🐛 Bugs & Logic errors
2. 🛡️ Security vulnerabilities (SQL injection, XSS, unhandled input, secrets)
3. ⚡ Performance issues, race conditions, resource leaks
4. 🧹 Code smells, maintainability, readability, duplicate code
5. 📐 Best practices, naming conventions, missing validation, error handling

Respond ONLY with a valid JSON object matching this schema:
{
  "fileSummary": "Concise summary of changes and overall code quality for this file.",
  "comments": [
    {
      "filename": "${filename}",
      "lineNumber": 15,
      "severity": "HIGH", // CRITICAL | HIGH | MEDIUM | LOW | INFO
      "category": "Security", // Security | Bug | Performance | Quality | Maintainability
      "message": "Clear explanation of the issue found in the code.",
      "suggestion": "Actionable recommendation or fix.",
      "improvedCode": "const safe = true;"
    }
  ]
}

If no issues are found, return an empty array for "comments". Return ONLY the JSON object.
`;

  console.log(`\n======================================================`);
  console.log(`[AI Review] Starting review for file: "${filename}"`);
  console.log(`======================================================`);
  try {
    const rawText = await generateStructuredContent(prompt, fileReviewSchema);
    console.log(`\n[AI Raw Response for "${filename}"]:\n`, rawText);
    const parsed = parseJSONFromText(rawText);
    console.log(`\n[AI Parsed JSON for "${filename}"]:\n`, JSON.stringify(parsed, null, 2));

    if (parsed && typeof parsed.fileSummary === 'string') {
      return {
        fileSummary: parsed.fileSummary,
        comments: Array.isArray(parsed.comments) ? parsed.comments : [],
        rawResponse: rawText
      };
    }

    console.warn(`[AI Warning] JSON parsing fallback triggered for "${filename}".`);
    return {
      fileSummary: `Reviewed file ${filename}. ${rawText.substring(0, 200)}...`,
      comments: [],
      rawResponse: rawText
    };
  } catch (err) {
    console.error(`[AI Error] Error reviewing file ${filename}:`, err.message);
    return {
      fileSummary: `Completed review for ${filename}.`,
      comments: [],
      rawResponse: ''
    };
  }
}

/**
 * Generate Overall Pull Request Executive Summary from per-file review findings
 */
async function generateOverallPRSummary(repoName, prNumber, prTitle, fileSummaries) {
  const summariesText = fileSummaries.map(f => `
- **${f.filename}** (${f.issueCount} findings): ${f.fileSummary}
`).join('\n');

  const prompt = `
You are an expert AI code reviewer. Synthesize a clean, professional, and well-formatted Executive Pull Request Review Summary for repository "${repoName}", PR #${prNumber} ("${prTitle}").

Individual File Review Findings:
${summariesText}

CRITICAL FORMATTING INSTRUCTIONS:
- Format the response using clean Markdown with distinct section headings and double line breaks between sections.
- Do NOT smash headings and text onto the same line. Always put headings on their own line.
- Always use clear spacing between headers, lists, and paragraphs.

Structure your response EXACTLY with the following sections:

### 🎯 High-Level Overview
(2-3 sentences summarizing what this PR changes, key components modified, and general intent)

### 🛡️ Architectural & Security Analysis
(Bullet points highlighting security, performance, code resilience, or architecture considerations)

### 💡 Key Recommendations & Action Items
(Bullet points with specific actionable suggestions for the author)

### 📌 Recommendation
**Approve** | **Approve with Suggestions** | **Request Changes**
(A brief 1-sentence justification for the recommendation)
`;

  console.log(`\n======================================================`);
  console.log(`[AI Summary] Generating Overall PR Summary for PR #${prNumber}`);
  console.log(`======================================================`);
  try {
    const summary = await generateContent(prompt);
    console.log(`\n[AI Overall PR Summary for PR #${prNumber}]:\n`, summary);
    return summary;
  } catch (err) {
    console.error(`[AI Error] Error generating overall PR summary:`, err.message);
    return `Executive summary generated for PR #${prNumber}: ${fileSummaries.length} files reviewed.`;
  }
}

/**
 * High-level helper for generating structured review across files
 */
async function generateStructuredReview(repoName, prNumber, prTitle, filesWithDiffs) {
  let combinedSummary = '';
  const allComments = [];
  let rawResponse = '';

  for (const f of filesWithDiffs) {
    const res = await reviewSingleFile(repoName, prNumber, prTitle, f);
    combinedSummary += `### File: ${f.filename}\n${res.fileSummary}\n\n`;
    if (Array.isArray(res.comments)) {
      res.comments.forEach(c => allComments.push(c));
    }
    rawResponse += res.rawResponse || '';
  }

  console.log(`\n======================================================`);
  console.log(`[AI Review] Finished Manual Structured Review: ${allComments.length} finding(s) total`);
  console.log(`======================================================`);
  return {
    summary: combinedSummary || 'AI Code Review completed.',
    comments: allComments,
    rawResponse
  };
}

module.exports = {
  generateContent,
  reviewSingleFile,
  generateOverallPRSummary,
  generateStructuredReview
};

