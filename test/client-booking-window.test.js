const assert = require('node:assert/strict')
const test = require('node:test')
const Joi = require('joi')
const { appointmentDateForStorage, exceedsClientBookingWindow } = require('../app/helpers/appointment-date')

test('El último día en Madrid se incluye entero y el siguiente se rechaza', () => {
    const cases = [
        ['2027-01-30T23:00:00Z', '2027-02-28', '2027-03-01'],
        ['2028-01-30T23:00:00Z', '2028-02-29', '2028-03-01'],
        ['2027-12-30T23:00:00Z', '2028-01-31', '2028-02-01'],
        ['2027-04-29T21:59:59Z', '2027-05-29', '2027-05-30'],
        ['2027-04-29T22:00:00Z', '2027-05-30', '2027-05-31'],
    ]
    for (const [instant, lastDay, nextDay] of cases) {
        const now = new Date(instant)
        assert.equal(exceedsClientBookingWindow(`${lastDay} 23:59:59`, now), false, instant)
        assert.equal(exceedsClientBookingWindow(`${nextDay} 00:00:00`, now), true, instant)
    }
})

test('El límite comprueba la misma fecha que se guarda para los formatos de la API', () => {
    const now = new Date('2027-06-15T10:00:00Z')
    const cases = [
        ['2027-07-15', '2027-07-15 00:00:00', false],
        ['2027-07-15 23:59', '2027-07-15 23:59:00', false],
        ['2027/07/15 23:59:59', '2027-07-15 23:59:59', false],
        ['2027-07-15T23:59:59.999', '2027-07-15 23:59:59', false],
        ['2027-07-15T21:59:59Z', '2027-07-15 23:59:59', false],
        ['2027-07-15T22:00:00Z', '2027-07-16 00:00:00', true],
        ['2027-07-16T00:00:00+02:00', '2027-07-16 00:00:00', true],
        ['2027-07-16T00:00:00+03:00', '2027-07-15 23:00:00', false],
        [Date.parse('2027-07-15T22:00:00Z'), '2027-07-16 00:00:00', true],
        ['2027-12-15 10:00', '2027-12-15 10:00:00', true],
    ]
    for (const [input, expectedDate, exceeds] of cases) {
        const { value, error } = Joi.date().validate(input)
        assert.ifError(error)
        const storedDate = appointmentDateForStorage(input, value)
        assert.equal(storedDate, expectedDate)
        assert.equal(exceedsClientBookingWindow(storedDate, now), exceeds)
    }
})
