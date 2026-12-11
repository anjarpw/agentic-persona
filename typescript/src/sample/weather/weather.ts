export type WeatherReportState = {
    reportByDay: Record<string, string>
    /** The days to report, both included, in YYYY-MM-DD; null until it is set. */
    range: { rangeFrom: string; rangeTo: string } | null
    /** The equipment getEquipment gave for each day (YYYY-MM-DD), i.e. which days it has been called for. */
    equipmentByDay: Record<string, string[]>
    /** Whether the agent has confirmed equipmentsToBring is complete; any change to the list clears it. */
    equipmentConfirmed: boolean
}

export type DailyWeatherReport = {
    condition: WeatherCondition
    temperature: number
}

type WeatherCondition = "cloudy" | "sunny" | "rainy" | "windy" 

const WEATHER_CONDITIONS: WeatherCondition[] = [
    "cloudy",
    "sunny",
    "rainy",
    "cloudy",
    "sunny",
    "sunny",
    "cloudy",
]

const MS_PER_DAY = 24 * 60 * 60 * 1000

export function getWeather(day: string): DailyWeatherReport {
    // day is in YYYY-MM-DD (parsed as UTC midnight)
    const ms = Date.parse(day)
    if (Number.isNaN(ms)) {
        throw new Error(`Invalid day "${day}", expected YYYY-MM-DD`)
    }

    // whole days since 1970-01-01
    const daysSinceEpoch = Math.floor(ms / MS_PER_DAY)
    // modulo that stays non-negative for dates before 1970
    const mod = (n: number, m: number) => ((n % m) + m) % m

    return {
        condition: WEATHER_CONDITIONS[mod(daysSinceEpoch, 7)] as WeatherCondition,
        temperature: -10 + (3*mod(daysSinceEpoch, 13)),
    }
}

export function getEquipment(report: DailyWeatherReport): string[]{
    const equipments: string[] = []
    if(report.temperature < 0){
        equipments.push("heater")
        equipments.push("hot-chocolate")
    }
    if(report.temperature < 10){
        equipments.push("jacket")
    }
    if(report.temperature > 25){
        equipments.push("fan")
    }
    if(report.condition == "sunny"){
        equipments.push("sunscreen")
        equipments.push("eyeglass")
    }
    if(report.condition == "rainy"){
        equipments.push("raincoat")
        equipments.push("umbrella")
        equipments.push("boot")
    }
    if(report.condition == "cloudy"){
        equipments.push("umbrella")
    }
    
    return equipments
}