'use strict'

const { default: Expo } = require('expo-server-sdk')
const createJsonError = require('../../errors/create-json-error')
const { sendMailCitaCancelada } = require('../../helpers/mail-smtp-SendGrid')
const logger = require('../../logs/logger')
const { cancelAppointment } = require('../../repositories/appointment-repository')
const { findUserById } = require('../../repositories/users-repository')
const {
    createNotification,
} = require('../../repositories/notifications-repository')
const { getBarberById } = require('../../repositories/barbers-repository')

async function cancelAppointmentById(req, res) {
    try {
        const { idUser, role } = req.auth
        const { idAppointment } = req.params

        if (role !== 'admin') {
            logger.info(
                `El usuario con id: ${idUser} cancelando la cita con id: ${idAppointment}`
            )
        }
        const appointment = await cancelAppointment(Number(idAppointment), {
            idUser,
            asAdmin: role === 'admin',
        })

        const io = req.app.get('socketio')

        io.emit('cancelAppointment', appointment.idAppointment)

        logger.info(
            `El usuario con id: ${idUser} ha cancelado la cita con id: ${idAppointment}`
        )
        if (role === 'admin') {
            const user = await findUserById(appointment.idUser)
            const barber = await getBarberById(appointment.idBarber)
            //Enviar notificación al usuario
            const expo = new Expo()
            const expoPushToken = user.pushToken
            const title = 'Cita cancelada'
            const message = `Su cita con ${barber.name} ha sido cancelada, por favor contacte con la barbería para más información.`

            const messages = [
                {
                    to: expoPushToken,
                    sound: 'default',
                    title: title,
                    body: message,
                    data: { withSome: 'data' },
                },
            ]
            if (Expo.isExpoPushToken(expoPushToken)) {
                const chunks = expo.chunkPushNotifications(messages)
                const tickets = []
                for (const chunk of chunks) {
                    try {
                        const ticketChunk =
                            await expo.sendPushNotificationsAsync(chunk)
                        tickets.push(...ticketChunk)
                        await createNotification(
                            appointment.idUser,
                            title,
                            message
                        )
                    } catch (error) {
                        logger.error(
                            `Error al enviar las notificaciones a los administradores de la app`,
                            error
                        )
                    }
                }
                logger.info(
                    `El usuario con id: ${idUser} ha recibido una notificación de cancelación de cita`
                )
            }
            const email = user.email?.trim()
            if (email) {
                try {
                    await sendMailCitaCancelada(user.nameUser, email)
                    logger.info(
                        `El usuario con id: ${appointment.idUser} ha recibido un mail de cancelación de cita`
                    )
                } catch {
                    logger.warn(
                        `La cita con id: ${idAppointment} quedó cancelada y falló el aviso por correo`
                    )
                }
            }
        }

        res.status(200).send({ message: 'Cita cancelada' })
    } catch (error) {
        const { idAppointment } = req.params
        logger.error(
            `Error al cancelar la cita con id: ${idAppointment}`,
            error
        )

        createJsonError(error, res)
    }
}

module.exports = cancelAppointmentById
