'use strict'

const Joi = require('joi')
const randomstring = require('randomstring')
const {
    findUserByEmail,
    findUserById,
    udpateUserById,
} = require('../../repositories/users-repository')
const createJsonError = require('../../errors/create-json-error')
const throwJsonError = require('../../errors/throw-json-error')
const { sendMailRegister } = require('../../helpers/mail-smtp-SendGrid')
const logger = require('../../logs/logger')

const schema = Joi.object().keys({
    nameUser: Joi.string().min(3).max(20).required(),
    email: Joi.string().email().required(),
    phone: Joi.string().min(7).max(20).required(),
})

async function updateUser(req, res) {
    try {
        const { idUser } = req.auth
        const { nameUser, email, phone } = req.body
        const { body } = req

        await schema.validateAsync(body)

        logger.info(
            `Usuario con id: ${idUser} ha actualizado su perfil con ${body}`
        )

        const userById = await findUserById(idUser)
        const user = await findUserByEmail(email)

        if (user && user.idUser !== idUser) {
            throwJsonError(409, 'Ya existe un usuario con ese email')
        }

        const verificationCode = email !== userById.email ? randomstring.generate(64) : null
        const updated = await udpateUserById({
            idUser,
            nameUser,
            email,
            phone,
            previousEmail: userById.email,
            verificationCode,
        })

        if (!updated) {
            throwJsonError(409, 'El perfil ha cambiado. Vuelve a intentarlo.')
        }

        if (verificationCode) {
            await sendMailRegister(nameUser, email, verificationCode)
        }

        logger.info(
            `Usuario con id: ${idUser} ha actualizado su perfil con ${body}`
        )

        res.send({ idUser, nameUser, email, phone, role: userById.role })
    } catch (err) {
        logger.error(
            `Usuario con id: ${req.auth.idUser} ha intentado actualizar su perfil con ${req.body}`
        )
        createJsonError(err, res)
    }
}

module.exports = updateUser
