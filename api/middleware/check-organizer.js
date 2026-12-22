const dbconn = require('../database/connector');
const queries = require('../queries/user');
const checkAuth = require('./check-auth');

/**
 * Allows organizers and admins. The role is read from the database rather than the login token, so
 * granting or removing it takes effect at once.
 */
module.exports = (req, res, next) => {
  checkAuth(req, res, async () => {
    try {
      const [user] = await dbconn.executeMysqlQuery(queries.GET_USER_BY_ID, [req.userData.userId]);
      if (!user || !['admin', 'organizer'].includes(user.role)) {
        return res.status(403).json({ message: 'Only organizers can do this.' });
      }
      req.userData.isAdmin = user.role === 'admin';
      next();
    } catch (error) {
      next(error);
    }
  });
};
