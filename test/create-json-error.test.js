'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const createJsonError = require('../app/errors/create-json-error');

function assertResponse(error, expectedStatus, expectedMessage) {
  const calls = [];
  createJsonError(error, {
    status(code) { calls.push(['status', code]); },
    send(body) { calls.push(['send', body]); }
  });
  assert.deepEqual(calls, [
    ['status', expectedStatus],
    ['send', { error: expectedMessage }]
  ]);
}

test('createJsonError hides internal details when the error has no status', () => {
  for (const error of [undefined, null, new Error('Detalle interno')]) {
    assertResponse(error, 500, 'Error interno del servidor');
  }
});

test('createJsonError falls back to 500 for invalid HTTP error statuses', () => {
  for (const status of [null, 0, 200, 302, 399, 600, 403.5, NaN, Infinity, '403', 'Acceso denegado']) {
    assertResponse({ status, message: 'Detalle interno' }, 500, 'Error interno del servidor');
  }
});

test('createJsonError preserves explicit HTTP errors and their messages', () => {
  for (const status of [400, 401, 403, 404, 409, 500, 503, 599]) {
    assertResponse({ status, message: 'Mensaje de la API' }, status, 'Mensaje de la API');
  }
  assertResponse(Object.assign(new Error('Acceso denegado'), { status: 403 }), 403, 'Acceso denegado');
});

test('createJsonError keeps the JSON error field when a valid status has no message', () => {
  assertResponse({ status: 404 }, 404, 'Error interno del servidor');
});
