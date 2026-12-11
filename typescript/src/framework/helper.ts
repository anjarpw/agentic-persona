
export function toDict<T>(list: T[], fn: (p: T) => string) {
    const dict: Record<string, T> = {}
    list.forEach(item => {
        const key = fn(item)
        dict[key] = item
    })
    return dict
}

export function generateUUID(): string {
    return crypto.randomUUID();
}
