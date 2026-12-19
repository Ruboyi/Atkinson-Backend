const getPool = require('../infrastructure/database-infrastructure')
const throwJsonError = require('../errors/throw-json-error')
const { exceedsClientBookingWindow, formatMadridDateTime, madridWallTimeToTimestamp } = require('../helpers/appointment-date')
const { createUserByAdmin } = require('./users-repository')

const LONG_SERVICES = [13, 14, 16]
const LONG_SERVICE_SECONDS = 60 * 60
const STANDARD_SERVICE_SECONDS = 30 * 60
const BLOCKED_APPOINTMENT_USER_ID = 76
const FAMILY_USERS = [561, 615, 1716]
const MAX_APPOINTMENTS_PER_USER = 3
const LIMIT_ABSENCES = 2
const TLF_ADMIN = '608 19 44 32'
const MINIMUM_CANCELLATION_HOURS = 12
const MILLISECONDS_PER_HOUR = 3600000

async function withAppointmentTransaction(write) {
    const pool = await getPool()
    const connection = await pool.getConnection()

    try {
        // Every read after waiting for a row lock sees the latest committed data.
        await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
        await connection.beginTransaction()
        const result = await write(connection)
        await connection.commit()
        return result
    } catch (error) {
        try {
            await connection.rollback()
        } catch {
            connection.destroy()
        }
        throw error
    } finally {
        connection.release()
    }
}

async function lockUser(connection, idUser) {
    const [[user]] = await connection.query(
        'SELECT absences FROM users WHERE idUser = ? FOR UPDATE',
        [idUser]
    )
    if (!user) throwJsonError(400, 'El usuario no existe')
    return user
}

async function lockBarbers(connection, ...barberIds) {
    // Writers lock the user first, then barber rows in ascending primary key order.
    const orderedIds = [...new Set(barberIds.map(Number))].sort((a, b) => a - b)
    for (const id of orderedIds) {
        const [[barber]] = await connection.query(
            'SELECT idBarber FROM barbers WHERE idBarber = ? FOR UPDATE',
            [id]
        )
        if (!barber) throwJsonError(400, 'El barbero no existe')
    }
}

async function rejectOverlap(connection, {
    idBarber,
    appointmentDate,
    idService,
    idUser,
    idAppointment = null,
}, { asAdmin }) {
    const isBlock = Number(idUser) === BLOCKED_APPOINTMENT_USER_ID
    const duration = LONG_SERVICES.includes(Number(idService))
        ? LONG_SERVICE_SECONDS
        : STANDARD_SERVICE_SECONDS

    // Strict inequalities allow either appointment to start when the other ends.
    const [[conflict]] = await connection.query(
        `SELECT 1 FROM appointments
         WHERE idBarber = ? AND canceled = 0
           AND (? OR idUser = ? OR DATE_FORMAT(appointmentDate, '%Y-%m-%d %H:%i') = ?)
           AND TIMESTAMPDIFF(SECOND, appointmentDate, ?) > ?
           AND TIMESTAMPDIFF(SECOND, appointmentDate, ?) <
               CASE WHEN idService IN (?) THEN ? ELSE ? END
           AND (? IS NULL OR idAppointment <> ?)
         LIMIT 1`,
        [
            idBarber,
            !asAdmin || isBlock,
            BLOCKED_APPOINTMENT_USER_ID,
            appointmentDate.slice(0, 16),
            appointmentDate,
            -duration,
            appointmentDate,
            LONG_SERVICES,
            LONG_SERVICE_SECONDS,
            STANDARD_SERVICE_SECONDS,
            idAppointment,
            idAppointment,
        ]
    )
    if (conflict) {
        throwJsonError(409, 'El barbero ya tiene una cita que se solapa con ese horario')
    }
}

async function checkClientBookingLimits(connection, idUser, absences) {
    if (!FAMILY_USERS.includes(Number(idUser))) {
        const [[{ total }]] = await connection.query(
            `SELECT COUNT(*) AS total FROM appointments
             WHERE idUser = ? AND canceled = 0 AND appointmentDate >= ?`,
            [idUser, formatMadridDateTime(new Date())]
        )
        if (total >= MAX_APPOINTMENTS_PER_USER) {
            throwJsonError(
                400,
                `No se puede realizar la reserva. Ya tienes el máximo de ${MAX_APPOINTMENTS_PER_USER} citas.`
            )
        }
    }
    if (absences >= LIMIT_ABSENCES) {
        throwJsonError(
            400,
            `Tienes ${absences} ausencias registradas. Por favor, contacta con el administrador para poder reservar una cita. Tlf: ${TLF_ADMIN}`
        )
    }
}

async function createAppointment(appointmentData, { asAdmin = false } = {}) {
    const { barberId, appointmentDate, serviceId, barbershopId } = appointmentData

    if (!asAdmin && exceedsClientBookingWindow(appointmentDate)) {
        throwJsonError(400, 'Solo puedes reservar hasta un mes por adelantado.')
    }

    return withAppointmentTransaction(async connection => {
        let { idUser } = appointmentData
        let user
        if (asAdmin && !idUser) {
            idUser = await createUserByAdmin(appointmentData, connection)
            if (!idUser) throwJsonError(400, 'No se pudo crear el usuario para la cita')
        } else {
            user = await lockUser(connection, idUser)
        }

        await lockBarbers(connection, barberId)
        await rejectOverlap(
            connection,
            { idBarber: barberId, appointmentDate, idService: serviceId, idUser },
            { asAdmin }
        )
        if (!asAdmin) await checkClientBookingLimits(connection, idUser, user.absences)

        const [result] = await connection.query(
            `INSERT INTO appointments (idUser, idBarber, appointmentDate, idService, idBarbershop)
             VALUES (?, ?, ?, ?, ?)`,
            [idUser, barberId, appointmentDate, serviceId, barbershopId]
        )
        return getActiveAppointment(connection, result.insertId)
    })
}

async function getActiveAppointment(connection, idAppointment) {
    const [[appointment]] = await connection.query(
        `SELECT *, DATE_FORMAT(appointmentDate, '%Y-%m-%d %H:%i:%s') AS appointmentWallTime
         FROM appointments WHERE idAppointment = ? AND canceled = 0`,
        [idAppointment]
    )
    return appointment
}

async function getAppointmentToWrite(connection, idAppointment, {
    idUser,
    asAdmin,
    missingStatus,
    missingMessage,
}) {
    const initial = await getActiveAppointment(connection, idAppointment)
    if (!initial || (!asAdmin && initial.idUser !== Number(idUser))) {
        throwJsonError(missingStatus, missingMessage)
    }

    await lockUser(connection, initial.idUser)
    // Another writer may have moved or canceled the appointment while this one waited.
    const appointment = await getActiveAppointment(connection, idAppointment)
    if (!appointment) throwJsonError(missingStatus, missingMessage)
    return appointment
}

async function updateAppointment(data) {
    const { idAppointment, idService, idBarber, appointmentDate, barbershopId } = data
    return withAppointmentTransaction(async connection => {
        const current = await getAppointmentToWrite(connection, idAppointment, {
            asAdmin: true,
            missingStatus: 400,
            missingMessage: 'La cita no existe',
        })
        await lockBarbers(connection, current.idBarber, idBarber)
        await rejectOverlap(connection, { ...data, idUser: current.idUser }, { asAdmin: true })

        if (madridWallTimeToTimestamp(appointmentDate) < Date.now()) {
            throwJsonError(400, 'La hora de la cita ya ha pasado')
        }

        await connection.query(
            `UPDATE appointments SET idService = ?, appointmentDate = ?, idBarber = ?, idBarbershop = ?
             WHERE idAppointment = ? AND canceled = 0`,
            [idService, appointmentDate, idBarber, barbershopId, idAppointment]
        )
        return getActiveAppointment(connection, idAppointment)
    })
}

async function cancelAppointment(idAppointment, { idUser, asAdmin }) {
    const missingMessage = 'No se encontró la cita'
    if (!Number.isSafeInteger(idAppointment) || idAppointment <= 0) {
        throwJsonError(404, missingMessage)
    }

    return withAppointmentTransaction(async connection => {
        const appointment = await getAppointmentToWrite(connection, idAppointment, {
            idUser,
            asAdmin,
            missingStatus: 404,
            missingMessage,
        })
        await lockBarbers(connection, appointment.idBarber)

        if (!asAdmin) {
            const remainingTime = madridWallTimeToTimestamp(appointment.appointmentWallTime) - Date.now()
            if (remainingTime < 0) {
                throwJsonError(404, missingMessage)
            }
            const remainingHours = Math.ceil(remainingTime / MILLISECONDS_PER_HOUR)
            if (remainingHours < MINIMUM_CANCELLATION_HOURS) {
                throwJsonError(
                    400,
                    `No se puede cancelar la cita. Debe haber al menos ${MINIMUM_CANCELLATION_HOURS} horas de anticipación.`
                )
            }
        }

        await connection.query(
            'UPDATE appointments SET canceled = 1 WHERE idAppointment = ? AND canceled = 0',
            [idAppointment]
        )
        return appointment
    })
}

// Dame todas las citas desde el dia de hoy
async function getAppoiments(date) {
    const pool = await getPool()
    const sql = `SELECT * FROM appointments WHERE appointmentDate >= ? AND canceled = 0`
    const [appointments] = await pool.query(sql, date)
    return appointments
}

//Dame todas las citas de un dia especifico
async function getAppoimentsByDate(date, idBarbershop) {
    const pool = await getPool()
    const init = date + ' 00:00:00'
    const end = date + ' 23:59:59'
    // const sql = `SELECT * FROM appointments WHERE appointmentDate  BETWEEN ? AND ? AND canceled = 0`
    const sql = `SELECT * FROM appointments WHERE appointmentDate BETWEEN ? AND ? AND canceled = 0 AND idBarbershop = ?`
    const [appointments] = await pool.query(sql, [init, end, idBarbershop])
    return appointments
}

async function getAppoimentsByBarberId(barberId) {
    const pool = await getPool()
    const sql = `SELECT * FROM appointments WHERE idBarber = ? AND canceled = 0`
    const [appointments] = await pool.query(sql, barberId)
    return appointments
}

async function getAppoimentsByBarberIdAndDate(barberId, date) {
    const pool = await getPool()
    const sql = `SELECT * FROM appointments WHERE idBarber = ? AND appointmentDate >= ? AND canceled = 0`
    const [appointments] = await pool.query(sql, [barberId, date])
    return appointments
}

// Traer todos los appointments de un usuario desde la fecha actual
async function getAppoimentsByUserId(userId) {
    const pool = await getPool()
    const sql = `SELECT * FROM appointments WHERE idUser = ? AND appointmentDate >= ? AND canceled = 0`
    const [appointments] = await pool.query(sql, [userId, new Date()])
    return appointments
}
// Traer todos los appointments de un usuario desde antes de la fecha actual
async function getNumberOfAppointmentsByUserIdBeforeNow(userId) {
    const pool = await getPool()
    const sql = `SELECT COUNT(*) AS appointmentCount FROM appointments WHERE idUser = ? AND appointmentDate <= ? AND canceled = 0`
    const [result] = await pool.query(sql, [userId, new Date()])
    const appointmentCount = result[0].appointmentCount
    return appointmentCount
}

// Traer numero de citas canceladas de un usuario
async function getNumberOfAppointmentsCanceledByUserId(userId) {
    const pool = await getPool()
    const sql = `SELECT COUNT(*) AS appointmentCount FROM appointments WHERE idUser = ? AND canceled = 1`
    const [result] = await pool.query(sql, userId)
    const appointmentCount = result[0].appointmentCount
    return appointmentCount
}

module.exports = {
    createAppointment,
    updateAppointment,
    cancelAppointment,
    getAppoimentsByBarberId,
    getAppoimentsByBarberIdAndDate,
    getAppoimentsByUserId,
    getAppoiments,
    getAppoimentsByDate,
    getNumberOfAppointmentsByUserIdBeforeNow,
    getNumberOfAppointmentsCanceledByUserId,
}
