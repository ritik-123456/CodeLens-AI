const User = require("../models/user.model");
const bcrypt = require("bcryptjs");

module.exports.register = async (req, res) => {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
        return res.status(400).json({ error: "Name, email and password are required" });
    }

    try {
        // Check if user already exists
        const existingUser = await User.findByEmail(email);

        if (existingUser) {
            return res.status(400).json({ error: "User already exists" });
        }

        // Hash the password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Create the user
        const newUser = await User.create({ name, email, password: hashedPassword });

        req.login(newUser, (err) => {
            if (err) console.error("Session login error after register:", err);
            const { password: _, ...userWithoutPassword } = newUser;
            return res.status(201).json({ ...userWithoutPassword, isGithubConnected: false });
        });
    } catch (err) {
        console.error("Error registering user:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
};

module.exports.login = async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({ error: "Email and password are required" });
    }

    try {
        // Find the user
        const user = await User.findByEmail(email);

        if (!user) {
            return res.status(404).json({ error: "User not found" });
        }

        // Compare password
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ error: "Invalid credentials" });
        }

        req.login(user, (err) => {
            if (err) console.error("Session login error after login:", err);
            const isGithubConnected = !!(user && user.accessToken);
            const { password: _, ...userWithoutPassword } = user;
            return res.status(200).json({ ...userWithoutPassword, isGithubConnected });
        });
    } catch (err) {
        console.error("Error logging in user:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
};
