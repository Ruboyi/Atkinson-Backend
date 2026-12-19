const madridDateTime = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
})
const LOCAL_DATE_TIME = /^(\d{4}[-/]\d{2}[-/]\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/

function formatMadridDateTime(date) {
    return madridDateTime.format(date)
}

function appointmentDateForStorage(input, validatedDate) {
    // Both web clients send a Madrid wall time without a timezone offset.
    const localDate = typeof input === 'string' && LOCAL_DATE_TIME.exec(input.trim())

    if (localDate) {
        const [, date, time = '00:00', seconds = '00'] = localDate
        return `${date.replace(/\//g, '-')} ${time}:${seconds}`
    }

    return formatMadridDateTime(validatedDate)
}

function parseWallTimeAsUTC(wallTime) {
    return Date.parse(wallTime.replace(' ', 'T') + 'Z')
}

function madridWallTimeToTimestamp(wallTime) {
    const wallTimeAsUTC = parseWallTimeAsUTC(wallTime)
    const previousDay = wallTimeAsUTC - 86400000
    const offsetBefore = parseWallTimeAsUTC(formatMadridDateTime(new Date(previousDay))) - previousDay
    const candidate = wallTimeAsUTC - offsetBefore
    const adjustedWallTime = parseWallTimeAsUTC(formatMadridDateTime(new Date(candidate)))
    // At a clock change, use the earlier instant for repeated times and advance skipped times.
    return candidate + Math.max(0, wallTimeAsUTC - adjustedWallTime)
}

module.exports = {
    appointmentDateForStorage,
    formatMadridDateTime,
    madridWallTimeToTimestamp,
}
