import bcrypt from "bcryptjs";

const saltRounds = 12;

export const hashPassword = async (password: string) => bcrypt.hash(password, saltRounds);
export const verifyPassword = async (password: string, passwordHash: string) => bcrypt.compare(password, passwordHash);
