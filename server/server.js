import "./setup_env.js";
import "dotenv/config";
import { createServer as createHttpServer } from "http";
import app from "./app.js";
import runMigrations from "./migrations.js";
import { CERT_PATH, KEY_PATH, IPList } from "./setup_certs.js";
import os from "os";
import fs from "fs";
import { createServer as createHttpsServer } from "https";
import net from "net";

const PORT = 3000;

//HTTPS server - real server
const httpsServer = createHttpsServer({
    cert: fs.readFileSync(CERT_PATH),
    key: fs.readFileSync(KEY_PATH)
}, app);

//HTTP server - redirection
const HOST = new Set( [
    "localhost",
    "::1", os.hostname()].concat(IPList()).map(function (hote) {
        return hote.toLowerCase();
    })
);

// "192.168.1.31:3000" -> "192.168.1.31", "[::1]:3000" -> "::1", en-tête invalide -> null
function transformHostName(host) {
    const result = /^(?:\[([0-9A-Fa-f:]+)\]|([A-Za-z0-9.-]+))(?::\d{1,5})?$/.exec(host);
    if (result === null) {
        return null;
    }
    return (result[1] || result[2]).toLowerCase();
}

const redirectServer = createHttpServer(function (request, response) {
    const host = request.headers.host;
    const nameHost = typeof host === "string" ? transformHostName(host) : null;
    if (nameHost === null || !HOST.has(nameHost)) {
        response.writeHead(400).end();
        return;
    }
    response.writeHead(301, { Location: "https://" + host + request.url }).end();
});

const server = net.createServer(function (socket) {
    socket.once("data", function (premierPaquet) {
        socket.pause();                 // 1. on arrête de lire
        socket.unshift(premierPaquet);  // 2. on "remet" le paquet lu dans le flux
        const cible = premierPaquet[0] === 0x16 ? httpsServer : redirectServer;
        cible.emit("connection", socket); // 3. on confie la connexion au bon serveur
        process.nextTick(function () {
            socket.resume();            // 4. il peut lire, en commençant par le paquet remis
        });
    });
    socket.on("error", function () {
        socket.destroy();               // client qui coupe brutalement : on ne plante pas
    });
});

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
