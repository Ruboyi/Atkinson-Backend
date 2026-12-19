'use strict'

const createJsonError = require('../../errors/create-json-error')
const { findUserById } = require('../../repositories/users-repository')
const logger = require('../../logs/logger')

function denySession(res) {
    return res.status(403).send({ error: 'Sesión no válida' })
}

async function getUserSession(req, res) {
    res.set('Cache-Control', 'no-store')
    const { idUser, role, exp } = req.auth
    if (!Number.isSafeInteger(idUser) || idUser <= 0 ||
        (role !== 'admin' && role !== 'user') || !Number.isFinite(exp)) {
        return denySession(res)
    }

    try {
        const user = await findUserById(idUser)
        if (!user || !user.verifiedAt || user.isBanned || user.role !== role) {
            return denySession(res)
        }

        return res.status(200).send({ idUser, role: user.role })
    } catch (error) {
        logger.error(`Error al comprobar la sesión del usuario con id:${idUser}`, error)
        return createJsonError(error, res)
    }
}

module.exports = getUserSession
