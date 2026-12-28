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

exports.countSubmitted = async (req, res) => {
  res.status(200).json({ count: await tournamentService.countSubmitted(req.userData) });
};

exports.submitTournament = async (req, res) => {
  await tournamentService.submitTournament(Number(req.params.id), req.body?.revision, req.userData);
  res.status(204).end();
};

exports.withdrawTournament = async (req, res) => {
  await tournamentService.withdrawTournament(Number(req.params.id), req.userData);
  res.status(204).end();
};

exports.sendBackTournament = async (req, res) => {
  await tournamentService.sendBackTournament(Number(req.params.id), req.body?.revision, req.body?.note, req.userData);
  res.status(204).end();
};

exports.approveTournament = async (req, res) => {
  res.status(200).json(await tournamentService.approveTournament(Number(req.params.id), req.body?.revision, req.userData));
};

exports.reopenTournament = async (req, res) => {
  res.status(200).json(await tournamentService.reopenTournament(Number(req.params.id), req.userData));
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
