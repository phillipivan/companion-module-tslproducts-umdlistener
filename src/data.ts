import { formatTally, type TallyColourName, type TallyFormat } from './colours.js'
import type { Display, V5Display, V5Location } from './displays.js'
import type { TallyNumber, V5Tally } from './feedbacks.js'
import type { TallyBits } from './tsl.js'

/** A 3.1 display as the data feedback and last message variable give it. Named as the variables are */
export type TallyData = { address: number; label: string } & Record<TallyNumber, boolean>
/** A 5.0 display as the data feedback and last message variable give it. Named as the variables are */
export type TallyDataV5 = { screen: number; address: number; label: string; brightness: TallyBits } & Record<
	V5Tally,
	number | TallyColourName
>

export function tallyDataOf(address: number, { label, tallies }: Display): TallyData {
	const [tally1, tally2, tally3, tally4] = tallies
	return { address, label, tally1, tally2, tally3, tally4 }
}

export function tallyDataV5Of({ screen, address }: V5Location, display: V5Display, format: TallyFormat): TallyDataV5 {
	return {
		screen,
		address,
		label: display.label,
		text_tally: formatTally(display.textTally, format),
		rh_tally: formatTally(display.rhTally, format),
		lh_tally: formatTally(display.lhTally, format),
		brightness: display.brightness,
	}
}
