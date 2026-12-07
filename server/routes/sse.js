import express from 'express';
import db from '../database.js';
const router = express.Router();

// For each connected user id, the set of their open connections (one per tab)
const clientsConnectes = new Map();

// Keeps a connection open so the server can push messages to the user
router.get('/agendas/stream', (request, response) => {
  const userId = response.locals.user.id;

  if(!userId){
    return response.status(401).end();
  }

  response.setHeader('Content-Type', 'text/event-stream');
  response.setHeader('Cache-Control', 'no-cache');
  response.setHeader('Connection', 'keep-alive');
  response.flushHeaders();

  if(!clientsConnectes.has(userId)){
    clientsConnectes.set(userId, new Set());
  }
  clientsConnectes.get(userId).add(response);

  // An empty comment from time to time so the connection is not cut
  const heartbeat = setInterval(() => {
    response.write(': ping\n\n');
  }, 25000);

  request.on('close', () => {
    clearInterval(heartbeat);
    const connexionsUtilisateur = clientsConnectes.get(userId);
    if(connexionsUtilisateur){
      connexionsUtilisateur.delete(response);
      if(connexionsUtilisateur.size === 0){
        clientsConnectes.delete(userId);
      }
    }
  });
});

// Sends a message to every open tab of one user
export function notifierUtilisateur(userId, payload) {
  const connexions = clientsConnectes.get(Number(userId));
  if(!connexions){
    return;
  }
  const message = `data: ${JSON.stringify(payload)}\n\n`;
  connexions.forEach((res) => {
    res.write(message);
  });
}

// Tells the owner and the users who accepted the share that something changed in the agenda.
// The author is notified too, so their other tabs are updated.
// The message only says what changed: the client reloads the data with the usual routes.
export function notifierMembresAgenda(idAgenda, type) {
  const requete = "SELECT id_utilisateur FROM agenda WHERE id_agenda = ? UNION SELECT id_utilisateur FROM partage WHERE id_agenda = ? AND etat = 'accepte'";
  const membres = db.prepare(requete).all(idAgenda, idAgenda);
  const message = { type: type, idAgenda: Number(idAgenda) };
  membres.forEach(({ id_utilisateur }) => {
    notifierUtilisateur(id_utilisateur, message);
  });
}

// Tells the owner of the agenda and the invited user that their share changed
export function notifierPartage(idAgenda, idInvite, type) {
  const agenda = db.prepare("SELECT id_utilisateur FROM agenda WHERE id_agenda = ?").get(idAgenda);
  const message = { type: type, idAgenda: Number(idAgenda) };
  if(agenda !== undefined){
    notifierUtilisateur(agenda.id_utilisateur, message);
  }
  notifierUtilisateur(idInvite, message);
}

export default router;
