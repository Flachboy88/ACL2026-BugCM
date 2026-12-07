import express from 'express';
import db from '../database.js';
const router = express.Router();

const clientsConnectes = new Map();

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

export function notifierMembresAgenda(agendaId, payload, exclureUserId = null) {
  const requete = "SELECT id_utilisateur FROM agenda WHERE id_agenda = ? UNION SELECT id_utilisateur FROM partage WHERE id_agenda = ? AND etat = 'accepte'";
  const membres = db.prepare(requete).all(agendaId, agendaId);
  membres.forEach(({ id_utilisateur }) => {
    if(!exclureUserId || id_utilisateur !== exclureUserId){
      notifierUtilisateur(id_utilisateur, payload);
    }
  });
}

export default router;