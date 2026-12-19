const Joi = require('joi')
const { createAppointment } = require('../../repositories/appointment-repository')
const createJsonError = require('../../errors/create-json-error')
const { getAppointmentDetails } = require('../../helpers/utils')
const { appointmentDateForStorage } = require('../../helpers/appointment-date')
const logger = require('../../logs/logger')
const { Expo } = require('expo-server-sdk')
const {
    getAllExpoPushTokenAdmin,
    findUserById,
} = require('../../repositories/users-repository')

const { getBarberById } = require('../../repositories/barbers-repository')
const { getServiceById } = require('../../repositories/services-repository')

const schema = Joi.object().keys({
    barberId: Joi.number().integer().positive().required(),
    appointmentDate: Joi.date().required(),
    serviceId: Joi.number().integer().positive().required(),
    barbershopId: Joi.number().integer().positive().required(),
})

async function createAppointmentController(req, res) {
    try {
        const { body } = req
        const { idUser } = req.auth

        logger.info(
            `Usuario con id: ${idUser} solicitando una cita con ${body}`
        )

        const data = await schema.validateAsync(body)
        const appointment = await createAppointment({
            ...data,
            idUser: Number(idUser),
            appointmentDate: appointmentDateForStorage(body.appointmentDate, data.appointmentDate),
        })
        const io = req.app.get('socketio')

        io.emit('newAppointment', await getAppointmentDetails(appointment))

        logger.info(
            `Usuario con id: ${idUser} ha solicitado una cita con ${body}`
        )

        // Envío de notificación a los administradores
        const expo = new Expo()
        const adminTokens = await getAllExpoPushTokenAdmin()
        const user = await findUserById(idUser)
        const barber = await getBarberById(body.barberId)
        const service = await getServiceById(body.serviceId)

        // Crear los mensajes a enviar a los administradores
        const messages = adminTokens.map(pushToken => ({
            to: pushToken.pushToken,
            sound: 'default',
            title: 'Cita confirmada con la app',
            body: `${user.nameUser} ha reservado una cita para el ${body.appointmentDate} ${service.name} con ${barber.name} `,
            data: { withSome: 'data' },
        }))

        const chunks = expo.chunkPushNotifications(messages)
        const tickets = []

        for (const chunk of chunks) {
            try {
                const ticketChunk = await expo.sendPushNotificationsAsync(chunk)
                tickets.push(...ticketChunk)
            } catch (error) {
                console.error(error)
                logger.error(
                    `Error al enviar las notificaciones a los administradores de la app`,
                    error
                )
            }
        }
        logger.info(
            `Se han enviando las notificaciones a los administradores de la app`
        )

        res.status(201).json({ idAppointment: appointment.idAppointment })
    } catch (error) {
        logger.error(`Error al crear la cita`, error)
        if (error.name === 'ValidationError') {
            createJsonError({ status: 400, message: 'Invalid appointment data' }, res)
        } else {
            createJsonError(error, res)
        }
    }
}

module.exports = createAppointmentController
