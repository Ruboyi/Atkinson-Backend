'use strict'

const { createHash, randomBytes } = require('node:crypto')
const Joi = require('joi')
const createJsonError = require('../../errors/create-json-error')
const { findUserByEmail, savePasswordResetToken } = require('../../repositories/users-repository')
const { sendMailRecoveryPasswordWeb } = require('../../helpers/mail-smtp-SendGrid')

const schema = Joi.object().keys({
    email: Joi.string().email().required(),
})

async function forgotPassword(req, res) {
    const { error, value } = schema.validate(req.body)
    if (error || !value) {
        return createJsonError({ status: 400, message: 'Introduce un correo válido' }, res)
    }

    try {
        const user = await findUserByEmail(value.email)
        if (!user) {
            return createJsonError({ status: 400, message: 'No existe usuario con este correo' }, res)
        }

        const token = 'r1_' + randomBytes(32).toString('hex')
        const tokenHash = createHash('sha256').update(token).digest('hex')
        const saved = await savePasswordResetToken(user.idUser, user.email, tokenHash)
        if (!saved) {
            return createJsonError({ status: 400, message: 'No existe usuario con este correo' }, res)
        }

        await sendMailRecoveryPasswordWeb(user.nameUser, user.email, token)
        res.status(200).send({ message: 'Correo enviado correctamente' })
    } catch {
        createJsonError({ status: 500, message: 'No se pudo enviar el enlace de recuperación' }, res)
    }
}

module.exports = forgotPassword
