import "./setup_env.js";
import "dotenv/config";
//import { createServer } from "http";
import app from "./app.js";
import runMigrations from "./migrations.js";
import { CERT_PATH, KEY_PATH } from "./setup_certs.js";
import fs from "fs";
import { createServer as createHttpsServer } from "https";

const PORT = 3000;

const server = createHttpsServer({
    cert: fs.readFileSync(CERT_PATH),
    key: fs.readFileSync(KEY_PATH)
}, app);

// Updates the database tables first, then starts the web server
try {
    runMigrations();
} catch (error) {
    console.error("Could not prepare the database: " + error.message);
    console.error("Check the files in database/migrations.");
    process.exit(1);
}

server.listen(PORT, function () {
    console.log("Server started on https://localhost:" + PORT);
});
