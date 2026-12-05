import "./setup_env.js";
import "dotenv/config";
import { createServer as createHttpServer } from "http";
import app from "./app.js";
import runMigrations from "./migrations.js";
import { CERT_PATH, KEY_PATH } from "./setup_certs.js";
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
const redirectServer = createHttpServer(function (request, response) {
    const host = request.headers.host;
    if (typeof host !== "string" || !/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host)) {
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
