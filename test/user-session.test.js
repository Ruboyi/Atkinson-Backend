'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const jwt = require('jsonwebtoken')

const testSecret = 'session-unit-test-secret'
const originalSecret = process.env.JWT_SECRET
process.env.JWT_SECRET = testSecret

const verifiedUser = { idUser: 42, role: 'user', verifiedAt: new Date(), isBanned: 0 }
const findUserById = test.mock.fn()
require.cache[require.resolve('../app/repositories/users-repository')] = {
    exports: { findUserById },
}
require.cache[require.resolve('../app/logs/logger')] = {
    exports: { error() {} },
}

const validateAuth = require('../app/middlewares/validate-auth')
const getUserSession = require('../app/controllers/users/get-user-session-controller')

if (originalSecret === undefined) delete process.env.JWT_SECRET
else process.env.JWT_SECRET = originalSecret

test.beforeEach(() => {
    findUserById.mock.resetCalls()
    findUserById.mock.mockImplementation(async () => verifiedUser)
})

function sign(role = 'user', options = { expiresIn: '1h' }, secret = testSecret) {
    return jwt.sign({ idUser: verifiedUser.idUser, role }, secret, options)
}

async function checkSession(token) {
    const req = { headers: { authorization: `Bearer ${token}` } }
    const res = {
        headers: {},
        set(name, value) { this.headers[name] = value },
        status(status) {
            this.statusCode = status
            return this
        },
        send(body) { this.body = body },
    }

    let response
    validateAuth(req, res, () => { response = getUserSession(req, res) })
    await response
    return res
}

test('confirma el rol firmado y vigente de una cuenta activa', async () => {
    for (const role of ['user', 'admin']) {
        findUserById.mock.mockImplementation(async () => ({ ...verifiedUser, role }))
        const res = await checkSession(sign(role))
        assert.equal(res.headers['Cache-Control'], 'no-store')
        assert.equal(res.statusCode, 200)
        assert.deepEqual(res.body, { idUser: verifiedUser.idUser, role })
    }
    assert.deepEqual(findUserById.mock.calls.map(({ arguments: args }) => args), [[42], [42]])
})

test('rechaza JWT caducados, con firma inválida o sin fecha de caducidad antes de leer usuarios', async () => {
    const expired = sign('user', { expiresIn: -1 })
    const invalid = sign('user', { expiresIn: '1h' }, 'another-test-secret')
    for (const token of [expired, invalid]) {
        await assert.rejects(() => checkSession(token), { status: 403 })
    }
    assert.equal((await checkSession(sign('user', {}))).statusCode, 403)
    assert.equal(findUserById.mock.callCount(), 0)
})

test('rechaza si el usuario ya no puede iniciar sesión o si el token contiene un rol desactualizado', async () => {
    const accounts = [
        undefined,
        { ...verifiedUser, verifiedAt: null },
        { ...verifiedUser, isBanned: 1 },
        { ...verifiedUser, role: 'admin' },
    ]
    for (const user of accounts) {
        findUserById.mock.mockImplementation(async () => user)
        const res = await checkSession(sign())
        assert.equal(res.statusCode, 403)
        assert.deepEqual(res.body, { error: 'Sesión no válida' })
    }
})

test('conserva un fallo de lectura como error interno', async () => {
    findUserById.mock.mockImplementation(async () => { throw new Error('Detalle de la base de datos') })

    const res = await checkSession(sign())
    assert.equal(res.statusCode, 500)
    assert.deepEqual(res.body, { error: 'Error interno del servidor' })
})
