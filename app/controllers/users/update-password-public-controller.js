'use strict'

const { createHash } = require('node:crypto')
const Joi = require('joi')
const bcrypt = require('bcryptjs')
const createJsonError = require('../../errors/create-json-error')
const {
    findPasswordResetUserId,
    consumePasswordResetToken,
} = require('../../repositories/users-repository')

const schema = Joi.object().keys({
    password: Joi.string().min(4).max(20).required(),
}).required()

function invalidLink(res) {
    return res.status(400).send({
        code: 'INVALID_PASSWORD_RESET_LINK',
        error: 'El enlace de recuperación no es válido, ha caducado o ya se ha utilizado. Solicita un nuevo enlace.',
    })
}

async function updatePasswordPublic(req, res) {
    const { code } = req.params
    if (!/^r1_[0-9a-f]{64}$/.test(code)) return invalidLink(res)

    const { error, value } = schema.validate(req.body)
    if (error) {
        return createJsonError({ status: 400, message: 'Introduce una contraseña de 4 a 20 caracteres' }, res)
    }

    try {
        const tokenHash = createHash('sha256').update(code).digest('hex')
        const idUser = await findPasswordResetUserId(tokenHash)
        if (!idUser) return invalidLink(res)

        const passwordHash = await bcrypt.hash(value.password, 12)
        const consumed = await consumePasswordResetToken(idUser, tokenHash, passwordHash)
        if (!consumed) return invalidLink(res)

        res.status(200).send({ message: 'Contraseña cambiada correctamente' })
    } catch {
        createJsonError({ status: 500, message: 'No se pudo cambiar la contraseña' }, res)
    }
}

module.exports = updatePasswordPublic
