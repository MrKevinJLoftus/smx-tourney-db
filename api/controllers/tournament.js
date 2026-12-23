const tournamentService = require('../services/tournamentService');
const entrantLookup = require('../services/entrantLookup');

exports.listTournaments = async (req, res) => {
  res.status(200).json(await tournamentService.listTournaments(req.userData));
};

exports.createTournament = async (req, res) => {
  res.status(201).json(await tournamentService.createNewTournament(req.body, req.userData));
};

exports.getTournament = async (req, res) => {
  res.status(200).json(await tournamentService.getTournament(req.params.id, req.userData));
};

exports.deleteTournament = async (req, res) => {
  await tournamentService.deleteTournament(req.params.id, req.userData);
  res.status(204).end();
};

exports.applyCommands = async (req, res) => {
  res.status(200).json(await tournamentService.applyCommands(Number(req.params.id), req.body, req.userData));
};

exports.matchNames = async (req, res) => {
  res.status(200).json(await entrantLookup.matchNames(req.body?.names));
};

exports.fetchStartGgEntrants = async (req, res) => {
  res.status(200).json(await entrantLookup.fetchStartGgEntrants(req.body?.url));
};

exports.linkSmxAccount = async (req, res) => {
  await entrantLookup.linkSmxAccount(Number(req.params.playerId), req.body?.smxAccountId, req.userData);
  res.status(204).end();
};
