const express = require('express');
const tournamentController = require('../controllers/tournament');
const asyncWrapper = require('../middleware/async-wrapper');
const checkOrganizer = require('../middleware/check-organizer');
const { HttpError } = require('../services/httpError');
const { StartGgGraphqlError } = require('../services/startGgClient');

const router = express.Router();

router.get('/', checkOrganizer, asyncWrapper(tournamentController.listTournaments));
router.post('/', checkOrganizer, asyncWrapper(tournamentController.createTournament));
router.post('/match-names', checkOrganizer, asyncWrapper(tournamentController.matchNames));
router.post('/startgg-entrants', checkOrganizer, asyncWrapper(tournamentController.fetchStartGgEntrants));
router.put('/players/:playerId(\\d+)/smx-account', checkOrganizer, asyncWrapper(tournamentController.linkSmxAccount));
router.get('/:id(\\d+)', checkOrganizer, asyncWrapper(tournamentController.getTournament));
router.delete('/:id(\\d+)', checkOrganizer, asyncWrapper(tournamentController.deleteTournament));
router.post('/:id(\\d+)/commands', checkOrganizer, asyncWrapper(tournamentController.applyCommands));

router.use((error, req, res, next) => {
  if (error instanceof HttpError) {
    return res.status(error.statusCode).json({ message: error.message, ...error.details });
  }
  if (error instanceof StartGgGraphqlError) return res.status(502).json({ message: error.message });
  next(error);
});

module.exports = router;
