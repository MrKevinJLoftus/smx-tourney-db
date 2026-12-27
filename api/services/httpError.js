/** An error with a status code and a message that is safe to show. */
class HttpError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} message
   * @param {object} [details] extra fields for the response body
   */
  constructor(statusCode, message, details = {}) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

module.exports = { HttpError };
