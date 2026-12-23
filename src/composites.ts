import type {
	CompanionGraphicsCompositeElementDefinitions,
	CompanionInputFieldColor,
	SomeButtonGraphicsElement,
} from '@companion-module/base'
import { colors } from './colours.js'
import type ModuleInstance from './main.js'

export enum CompositeElementId {
	/** 5.0 */
	TallyCorners = 'tally_corners',
}

/** The button colour of each side's tally, named as the variables and the data feedback have them */
export type TallyCornersOptions = { lh_tally: number; rh_tally: number }

export type CompositeElementSchema = {
	[CompositeElementId.TallyCorners]: { options: TallyCornersOptions }
}

/** The size of each square, as a percentage of the element */
export const CORNER_SIZE = 25
/** The gap between each square and the edges, as a percentage of the element: 2px on a 72px button */
export const CORNER_MARGIN = (2 / 72) * 100

const colourOption = <K extends keyof TallyCornersOptions>(id: K, label: string): CompanionInputFieldColor<K> => ({
	type: 'colorpicker',
	id,
	label,
	default: colors.black,
	returnType: 'number',
})

const corner = (name: string, x: number, option: keyof TallyCornersOptions): SomeButtonGraphicsElement => ({
	type: 'box',
	id: option,
	name,
	x,
	y: 100 - CORNER_SIZE - CORNER_MARGIN,
	width: CORNER_SIZE,
	height: CORNER_SIZE,
	color: { isExpression: true, value: `$(options:${option})` },
})

/** The elements for the protocol selected. Only 5.0 has left and right tallies */
export function UpdateCompositeElements(self: ModuleInstance): void {
	const elements: CompanionGraphicsCompositeElementDefinitions<CompositeElementSchema> = {
		[CompositeElementId.TallyCorners]:
			self.config.protocol === 'tsl5.0'
				? {
						type: 'composite',
						name: 'TSL 5.0 Tally Corners',
						description:
							'A square in the lower left and lower right corners, in the colours of the left and right tallies',
						options: [colourOption('lh_tally', 'Left Tally Colour'), colourOption('rh_tally', 'Right Tally Colour')],
						elements: [
							corner('Left Tally', CORNER_MARGIN, 'lh_tally'),
							corner('Right Tally', 100 - CORNER_SIZE - CORNER_MARGIN, 'rh_tally'),
						],
					}
				: undefined,
	}
	self.setCompositeElementDefinitions(elements)
}
