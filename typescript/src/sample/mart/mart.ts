export type MartState = {
    basket: BasketItem[]
    availableItems: Item[]
    /** Whether the cashier confirmed every item of the customer's order is in the basket (quest 'scanAll'); scanning another item clears it. */
    allItemsScanned: boolean
    /** Whether the customer has paid; the order is closed from then on.  */
    paymentCompleted: boolean
}
export type Item = {
    name: string
    sku: string // identifier
    quantity: number
    itemType: 'ordinary' | 'food' | 'coffee'    
    options: Record<string,string[]>
    
}
export type BasketItem = {
    id: string
    sku: string
    quantity: number
    status: 'requested' | 'ready'
    selectedOptions: Record<string,string>
    todoChecklists: Record<string, boolean>
}

export function generateDefaultMartState(): MartState {
    return {
        basket: [],
        allItemsScanned: false,
        paymentCompleted: false,
        availableItems: [
            { name: 'Caffe latte', sku: 'CF-LATTE', quantity: 20, itemType: 'coffee', options: { temperature: ['hot', 'iced'], syrup: ['none', 'vanilla', 'caramel', 'hazelnut'], milk: ['whole', 'oat', 'soy', 'almond'], sugar: ['none', 'less', 'normal', 'extra'] } },
            { name: 'Americano', sku: 'CF-AMERICANO', quantity: 20, itemType: 'coffee', options: { temperature: ['hot', 'iced'], syrup: ['none', 'vanilla', 'caramel', 'hazelnut'], sugar: ['none', 'less', 'normal', 'extra'] } },
            { name: 'Cappuccino', sku: 'CF-CAPPUCCINO', quantity: 15, itemType: 'coffee', options: { temperature: ['hot', 'iced'], syrup: ['none', 'vanilla', 'caramel', 'hazelnut'], milk: ['whole', 'oat', 'soy', 'almond'], sugar: ['none', 'less', 'normal', 'extra'] } },
            { name: 'Chicken bento', sku: 'FD-BENTO-CHICKEN', quantity: 10, itemType: 'food', options: { cutlery: ['none', 'spoon', 'fork', 'chopsticks'] } },
            { name: 'Beef curry rice', sku: 'FD-CURRY-BEEF', quantity: 8, itemType: 'food', options: { cutlery: ['none', 'spoon', 'fork', 'chopsticks'] } },
            { name: 'Onigiri tuna', sku: 'FD-ONIGIRI-TUNA', quantity: 12, itemType: 'food', options: {} },
            { name: 'Mineral water', sku: 'OR-WATER', quantity: 40, itemType: 'ordinary', options: {} },
            { name: 'Potato chips', sku: 'OR-CHIPS', quantity: 25, itemType: 'ordinary', options: {} },
            { name: 'Chocolate bar', sku: 'OR-CHOCOLATE', quantity: 30, itemType: 'ordinary', options: {} },
        ],
    }
}
/** The id for the next basket line: `B` and one more than the highest number in the basket, e.g. `B3`. */
export function generateBasketItemId(basket: readonly BasketItem[]): string {
    const highest = Math.max(0, ...basket.map((line) => Number(line.id.slice(1)) || 0))
    return `B${highest + 1}`
}

export const InstructionWords = {
    ADDING_ICE: 'adding ice',
    ADDING_SYRUP: 'adding syrup with flavor',
    ADDING_MILK: 'add milk or its substitution',
    ADDING_SUGAR: 'add sugar with given level',
    ADDING_UTENSIL: 'add utensil/cutlery of requested',
    REHEATING: 'reheat the food'


}
/** The steps of a basket item, from the options chosen for it, e.g. `syrupAdded:vanilla`; each is `false` (still to do) until it is done. */
export function generateChecklistInstruction(b: BasketItem): Record<string, boolean> {
    const { temperature, syrup, milk, sugar, cutlery } = b.selectedOptions
    const checklist: Record<string, boolean> = {}
    if (temperature === 'iced') checklist[InstructionWords.ADDING_ICE] = false
    if (syrup && syrup !== 'none') checklist[InstructionWords.ADDING_SYRUP] = false
    if (milk) checklist[InstructionWords.ADDING_MILK] = false
    if (sugar && sugar !== 'none') checklist[InstructionWords.ADDING_SUGAR] = false
    if (cutlery && cutlery !== 'none') checklist[InstructionWords.ADDING_UTENSIL] = false
    if (b.sku === 'FD-CURRY-BEEF') checklist[InstructionWords.REHEATING] = false
    return checklist
}
/** The status of a basket item from its checklist: 'ready' once every step is done (or there is none). */
export function isChecklistCompleted(todoChecklists: Readonly<Record<string, boolean>>): BasketItem['status'] {
    return Object.values(todoChecklists).every(Boolean) ? 'ready' : 'requested'
}

type Action = {
    name: string
    argument: Record<string, any>
}
/** What the cashier has done so far; each method matches one entry of `generateChecklistInstruction`. */
export class CashierActivityLog {
    private log: Action[] = []

    completePayment(){
        this.record('completePayment')               
    }

    getLog(): Readonly<Action>[] {
        return this.log
    }


    scan(item: Readonly<BasketItem>){
        this.record('scan',  { basketItemId: item.id, basketItemSku: item.sku})       
    }

    addIce(item: Readonly<BasketItem>): void {
        this.record('addIce', { basketItemId: item.id, basketItemSku: item.sku })
    }

    addSyrup(item: Readonly<BasketItem>, flavor: string): void {
        this.record('addSyrup', { basketItemId: item.id, basketItemSku: item.sku, flavor })
    }

    addMilk(item: Readonly<BasketItem>, variant: string): void {
        this.record('addMilk', { basketItemId: item.id, basketItemSku: item.sku, variant })
    }

    addSugar(item: Readonly<BasketItem>, level: string): void {
        this.record('addSugar', { basketItemId: item.id, basketItemSku: item.sku, level })
    }

    addUtensil(item: Readonly<BasketItem>, cutlery: string): void {
        this.record('addUtensil', { basketItemId: item.id, basketItemSku: item.sku, cutlery })
    }

    reheat(item: Readonly<BasketItem>): void {
        this.record('reheat', { basketItemId: item.id, basketItemSku: item.sku})
    }


    private record(name: string, argument: Record<string, any> = {}): void {
        this.log.push({ name, argument })
    }
}
