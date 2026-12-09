// Prepares the database without deleting anything: applies the missing migrations,
// then adds the test accounts that do not exist yet. Used by "npm start" and "npm run init_Db".
import bcrypt from "bcrypt";
import database from "./database.js";
import runMigrations from "./migrations.js";

const testUsers = [
    { nom: 'Mathias', email: 'TestMathias@gmail.com', motDePasse: 'TestMathias' },
    { nom: 'Corentin', email: 'TestCorentin@gmail.com', motDePasse: 'TestCorentin' },
    { nom: 'Romaric', email: 'TestRomaric@gmail.com', motDePasse: 'TesRomaric' },
    { nom: 'Nyar', email: 'TestNyar@gmail.com', motDePasse: 'TestNyar' },
    { nom: 'Martin', email: 'TestMartin@gmail.com', motDePasse: 'TestMartin' },
    { nom: 'Matteo', email: 'TestMatteo@gmail.com', motDePasse: 'TestMatteo' },
    { nom: 'User0', email: 'TestUser0@gmail.com', motDePasse: 'TestUser0' },
    { nom: 'User1', email: 'TestUser1@gmail.com', motDePasse: 'TestUser1' },
    { nom: 'User2', email: 'TestUser2@gmail.com', motDePasse: 'TestUser2' },
    { nom: 'User3', email: 'TestUser3@gmail.com', motDePasse: 'TestUser3' },
    { nom: 'User4', email: 'TestUser4@gmail.com', motDePasse: 'TestUser4' },
    { nom: 'User5', email: 'TestUser5@gmail.com', motDePasse: 'TestUser5' },
];

// Returns a random color like "#3fa2c4"
function getRandomHexColor() {
    const randomNumber = Math.floor(Math.random() * 16777215);
    return `#${randomNumber.toString(16).padStart(6, '0')}`;
}

// Creates a test account and its agenda, only if no account uses this email yet
function addTestUser(user) {
    const existingUser = database.prepare("SELECT id_utilisateur FROM utilisateur WHERE email = ?").get(user.email);
    if (existingUser) {
        return;
    }

    // The password is hashed before insertion, like at registration
    const motDePasseHash = bcrypt.hashSync(user.motDePasse, 10);
    const result = database.prepare("INSERT INTO utilisateur (nom, email, mot_de_passe_hash) VALUES (?, ?, ?)")
        .run(user.nom, user.email, motDePasseHash);
    database.prepare("INSERT INTO agenda (nom, couleur, description, id_utilisateur) VALUES (?, ?, ?, ?)")
        .run(user.nom, getRandomHexColor(), "default", result.lastInsertRowid);
    console.log("Test account created: " + user.email);
}

try {
    runMigrations();
    testUsers.forEach(addTestUser);
} catch (error) {
    console.error("Could not prepare the database: " + error.message);
    process.exit(1);
}
