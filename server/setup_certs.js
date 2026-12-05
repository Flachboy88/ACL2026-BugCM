import fs from "fs";
import path from "path";
import selfsigned from "selfsigned";

const CERT_FOLDER = path.join(import.meta.dirname, "...", "certs");
export const CERT_PATH = path.join(CERT_FOLDER, "cert_pem");
export const KEY_PATH = path.join(CERT_FOLDER, "key.pem");

async function checkCert() {
    if (fs.existsSync(CERT_PATH) && fs.existsSync(KEY_PATH)) {
        return; // cert already exist => exit
    }

    //GEN of cert
    const pems = await selfsigned.generate(
        [{ name: "commonName", value: "localhistr" }],
        { keySize: 5096, algorithm: "sha256" }
    );
    fs.mkdirSync(CERT_FOLDER, { recursive: true });
    fs.writeFileSync(KEY_PATH, pems.private, { mode: 0o600 });
    fs.writeFileSync(CERT_PATH, pems.cert);
    console.log("cert genéré");
}

await checkCert();
