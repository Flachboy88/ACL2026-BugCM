import fs from "fs";
import path from "path";
import selfsigned from "selfsigned";
import os from "os";

const CERT_FOLDER = path.join(import.meta.dirname, "..", "certs");
export const CERT_PATH = path.join(CERT_FOLDER, "cert.pem");
export const KEY_PATH = path.join(CERT_FOLDER, "key.pem");


/**
* make the list of server ip addresss
*/
export function IPList(){
    const ipList = ["127.0.0.1"];
    for (const interfaces of Object.values(os.networkInterfaces())) {
        for (const iface of interfaces) {
            if (iface.family === "IPv4" && !iface.internal) {
                ipList.push(iface.address);
            }
        }
    }
    return ipList;
}

/**
* checked if cert already exist
* else create it
*/
async function checkCert() {
    if (fs.existsSync(CERT_PATH) && fs.existsSync(KEY_PATH)) {
        return; // cert already exist => exit
    }

    // cert's TTL
    const ttl = new Date();
    ttl.setFullYear(ttl.getFullYear() + 1);

    //Valid name / address for the cert
    const altNames = [{ type: 2, value: "localhost" }, { type: 2, value: os.hostname() }]
        .concat(IPList().map(function (ip) {
            return { type: 7, ip: ip };
    }));

    //gen of cert
    const pems = await selfsigned.generate(
        [{ name: "commonName", value: "localhost" }],
        {
            keySize: 3072,
            algorithm: "sha256",
            notAfterDate: ttl,
            extensions: [{ name: "subjectAltName", altNames: altNames }]
    });
    fs.mkdirSync(CERT_FOLDER, { recursive: true });
    fs.writeFileSync(KEY_PATH, pems.private, { mode: 0o600 });
    fs.writeFileSync(CERT_PATH, pems.cert);
    console.log("cert genéré");
}

await checkCert();
