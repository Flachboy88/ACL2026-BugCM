import fs from "fs";
import path from "path";

const CERT_FOLDER = path.join(import.meta.dirname, "...", "certs");
export const CERT_PATH = path.join(CERT_FOLDER, "cert_pem");
export const KEY_PATH = path.join(CERT_FOLDER, "key.pem");

async function checkCert() {
    if (fs.existsSync(CERT_PATH) && fs.existsSync(KEY_PATH)) {
        return;
    }
    console.log("il faut gen un cert");
}

await checkCert();
