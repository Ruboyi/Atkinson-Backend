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

function clientBookingLastDay(now = new Date()) {
    const today = formatMadridDateTime(now).slice(0, 10)
    const lastDay = new Date(`${today.slice(0, 7)}-01T00:00:00Z`)
    // UTC is used only for calendar arithmetic on the Madrid date.
    lastDay.setUTCMonth(lastDay.getUTCMonth() + 2, 0)
    lastDay.setUTCDate(Math.min(Number(today.slice(8)), lastDay.getUTCDate()))
    return lastDay.toISOString().slice(0, 10)
}

function exceedsClientBookingWindow(appointmentDate, now) {
    const [day] = appointmentDate.split(' ')
    return Number(day.replaceAll('-', '')) > Number(clientBookingLastDay(now).replaceAll('-', ''))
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
    exceedsClientBookingWindow,
    formatMadridDateTime,
    madridWallTimeToTimestamp,
}
