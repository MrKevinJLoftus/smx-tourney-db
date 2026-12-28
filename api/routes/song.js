const express = require('express');
const songController = require('../controllers/song');
const asyncWrapper = require('../middleware/async-wrapper');
const checkAdmin = require('../middleware/check-admin');
const router = express.Router();

// Public routes
router.get("/", asyncWrapper(songController.getAllSongs));
router.get("/charts", asyncWrapper(songController.getAllCharts));
router.get("/:id/charts", asyncWrapper(songController.getChartsBySong));
router.get("/:id", asyncWrapper(songController.getSongById));

// Admin-only routes
router.post("/catalog/preview", checkAdmin, asyncWrapper(songController.previewSongCatalogRefresh));
router.post("/catalog/import", checkAdmin, asyncWrapper(songController.applySongCatalogRefresh));
router.post("/", checkAdmin, asyncWrapper(songController.createSong));
router.put("/:id", checkAdmin, asyncWrapper(songController.updateSong));
router.delete("/:id", checkAdmin, asyncWrapper(songController.deleteSong));

module.exports = router;

