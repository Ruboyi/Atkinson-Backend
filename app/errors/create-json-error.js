'use strict';

function createJsonError(error, res) {
  const status = error?.status;
  const validStatus = Number.isInteger(status) && status >= 400 && status <= 599;
  const fallbackMessage = 'Error interno del servidor';
  const message = validStatus ? error.message : fallbackMessage;

  res.status(validStatus ? status : 500);
  res.send({ error: message ?? fallbackMessage });
}

module.exports = createJsonError;
