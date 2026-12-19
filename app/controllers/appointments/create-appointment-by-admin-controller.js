const Joi = require('joi')
const { createAppointment } = require('../../repositories/appointment-repository')
const createJsonError = require('../../errors/create-json-error')
const throwJsonError = require('../../errors/throw-json-error')
const { getAppointmentDetails } = require('../../helpers/utils')
const { appointmentDateForStorage } = require('../../helpers/appointment-date')
const logger = require('../../logs/logger')

const schema = Joi.object().keys({
    barberId: Joi.number().integer().positive().required(),
    appointmentDate: Joi.date().required(),
    serviceId: Joi.number().integer().positive().required(),
    nameUser: Joi.string().min(3).max(120),
    phone: Joi.string().min(7).max(20),
    idUser: Joi.number().integer().min(0),
    barbershopId: Joi.number().integer().positive().required(),
})

async function createAppointmentByAdminController(req, res) {
    try {
        const { body, auth } = req
        const { role } = auth

        if (role !== 'admin') {
            throwJsonError(
                403,
                'No tienes permisos para crear citas como administrador'
            )
        }

        logger.info(
            `Admin con id: ${auth.idUser} solicitando una cita con ${body}`
        )

        const data = await schema.validateAsync(body)
        const appointment = await createAppointment(
            {
                ...data,
                appointmentDate: appointmentDateForStorage(body.appointmentDate, data.appointmentDate),
            },
            { asAdmin: true }
        )
        const { idAppointment } = appointment

        const io = req.app.get('socketio')
        io.emit('newAppointment', await getAppointmentDetails(appointment))

        logger.info(
            `Admin con id: ${auth.idUser} ha creado la cita con id: ${idAppointment}`
        )

        res.status(201).json({ idAppointment })
    } catch (error) {
        logger.error(`Error al crear la cita`, error)
        createJsonError(error, res)
    }
}

module.exports = createAppointmentByAdminController
