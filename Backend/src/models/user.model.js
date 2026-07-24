const prisma = require("./db");

const User = {
    create: async ({ name, email, password }) => {
        return await prisma.user.create({
            data: {
                name,
                username: name || (email ? email.split('@')[0] : 'user'),
                email,
                password
            }
        });
    },

    findByEmail: async (email) => {
        if (!email) return null;
        return await prisma.user.findUnique({
            where: { email }
        });
    },

    findById: async (id) => {
        if (!id) return null;
        return await prisma.user.findUnique({
            where: { id }
        });
    }
};

module.exports = User;
