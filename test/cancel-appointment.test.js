'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')

const appointment = { idAppointment: 123, idUser: 42, idBarber: 7 }
const cancelAppointment = test.mock.fn()
const sendMailCitaCancelada = test.mock.fn()
const findUserById = test.mock.fn()
const warn = test.mock.fn()

require.cache[require.resolve('../app/repositories/appointment-repository')] = {
    exports: { cancelAppointment },
}
require.cache[require.resolve('../app/repositories/users-repository')] = {
    exports: { findUserById },
}
require.cache[require.resolve('../app/repositories/barbers-repository')] = {
    exports: { getBarberById: async () => ({ name: 'Barbero' }) },
}
require.cache[require.resolve('../app/helpers/mail-smtp-SendGrid')] = {
    exports: { sendMailCitaCancelada },
}
require.cache[require.resolve('../app/logs/logger')] = {
    exports: { info() {}, error() {}, warn },
}

const cancelAppointmentById = require('../app/controllers/appointments/cancel-appointment-controllers')

test.beforeEach(() => {
    cancelAppointment.mock.mockImplementation(async () => appointment)
    sendMailCitaCancelada.mock.mockImplementation(async () => {})
    sendMailCitaCancelada.mock.resetCalls()
    warn.mock.resetCalls()
})

async function cancelAsAdmin(email) {
    findUserById.mock.mockImplementation(async () => ({ nameUser: 'Cliente', email }))
    const emit = test.mock.fn()
    const req = {
        auth: { idUser: 1, role: 'admin' },
        params: { idAppointment: String(appointment.idAppointment) },
        app: { get: () => ({ emit }) },
    }
    const res = {
        status(code) {
            this.statusCode = code
            return this
        },
        send(body) {
            this.body = body
        },
    }
    await cancelAppointmentById(req, res)
    return { status: res.statusCode, body: res.body, events: emit.mock.calls.map(call => call.arguments) }
}

const success = {
    status: 200,
    body: { message: 'Cita cancelada' },
    events: [['cancelAppointment', appointment.idAppointment]],
}

test('cancela una cita sin destinatario y omite el correo', async () => {
    for (const email of [null, undefined, '', '  ']) {
        assert.deepEqual(await cancelAsAdmin(email), success)
    }
    assert.equal(sendMailCitaCancelada.mock.callCount(), 0)
    assert.equal(warn.mock.callCount(), 0)
})

test('confirma la cancelación y registra el fallo si el envío se rechaza', async () => {
    sendMailCitaCancelada.mock.mockImplementation(async () => {
        throw new Error('Brevo no disponible')
    })
    assert.deepEqual(await cancelAsAdmin('cliente@example.test'), success)
    assert.equal(sendMailCitaCancelada.mock.callCount(), 1)
    assert.equal(warn.mock.callCount(), 1)
})

test('mantiene el aviso por correo si hay un destinatario', async () => {
    assert.deepEqual(await cancelAsAdmin('cliente@example.test'), success)
    assert.deepEqual(sendMailCitaCancelada.mock.calls.map(call => call.arguments), [
        ['Cliente', 'cliente@example.test'],
    ])
    assert.equal(warn.mock.callCount(), 0)
})

test('conserva el error cuando la propia cancelación falla', async () => {
    cancelAppointment.mock.mockImplementation(async () => {
        throw Object.assign(new Error('No se encontró la cita'), { status: 404 })
    })
    assert.deepEqual(await cancelAsAdmin('cliente@example.test'), {
        status: 404,
        body: { error: 'No se encontró la cita' },
        events: [],
    })
    assert.equal(sendMailCitaCancelada.mock.callCount(), 0)
})
