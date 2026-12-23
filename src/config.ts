import type { DropdownChoice, SomeCompanionConfigField } from '@companion-module/base'
import fs from 'node:fs'
import { TALLY_FORMAT_CHOICES, type TallyFormat } from './colours.js'

export const PortType = ['tcp', 'udp'] as const
export type PortType = (typeof PortType)[number]

export const Protocol = ['tsl3.1', 'tsl5.0'] as const
export type Protocol = (typeof Protocol)[number]

// A type alias, not an interface: InstanceTypes requires config to satisfy JsonObject, and interfaces don't
export type ModuleConfig = {
	port: number
	porttype: PortType
	protocol: Protocol
	/** How the 5.0 variables give the text, right and left tallies */
	tallyFormat: TallyFormat
	/** IP addresses to accept data from, separated by commas or spaces. Empty accepts any */
	allowedHosts: string
	/** Text removed from every label */
	filter: string
	verbose: boolean
}

export const DEFAULT_PORT = 9800

const PORT_TYPE_CHOICES = [
	{ id: 'tcp', label: 'TCP' },
	{ id: 'udp', label: 'UDP' },
] as const satisfies DropdownChoice<PortType>[]

const PROTOCOL_CHOICES = [
	{ id: 'tsl3.1', label: 'TSL 3.1' },
	{ id: 'tsl5.0', label: 'TSL 5.0' },
] as const satisfies DropdownChoice<Protocol>[]

/** What decides whether a port can be bound without elevated permissions */
export type HostEnvironment = {
	platform: NodeJS.Platform
	/** Undefined where the platform has no user ids, as on Windows */
	uid: number | undefined
	/** The lowest port an unprivileged process may bind */
	unprivilegedPortStart: number
}

/** The Linux default, used where the sysctl can't be read */
export const DEFAULT_UNPRIVILEGED_PORT_START = 1024

/**
 * net.ipv4.ip_unprivileged_port_start, which Linux uses in place of a fixed 1024. Docker sets it to 0 inside a
 * container, where any port can then be bound.
 */
function unprivilegedPortStart(): number {
	try {
		const value = Number(fs.readFileSync('/proc/sys/net/ipv4/ip_unprivileged_port_start', 'utf8').trim())
		return Number.isInteger(value) && value >= 0 ? value : DEFAULT_UNPRIVILEGED_PORT_START
	} catch {
		return DEFAULT_UNPRIVILEGED_PORT_START
	}
}

export function hostEnvironment(): HostEnvironment {
	const linux = process.platform === 'linux'
	return {
		platform: process.platform,
		uid: process.getuid?.(),
		unprivilegedPortStart: linux ? unprivilegedPortStart() : DEFAULT_UNPRIVILEGED_PORT_START,
	}
}

/**
 * The expression showing the privileged port warning. Linux, not root, and a port below the limit. The host checks
 * are fixed when the fields are built, so the expression only compares the port. A uid rather than the user name is
 * checked: os.userInfo() throws for a uid with no passwd entry, as a container run with an arbitrary uid has.
 */
export function privilegedPortWarningExpression(env: HostEnvironment): string {
	const linuxNonRoot = env.platform === 'linux' && env.uid !== 0
	return linuxNonRoot ? `$(options:port) < ${env.unprivilegedPortStart}` : 'false'
}

export function GetConfigFields(env: HostEnvironment = hostEnvironment()): SomeCompanionConfigField[] {
	return [
		{
			type: 'static-text',
			id: 'info',
			width: 12,
			label: 'Information',
			value:
				'This module listens to incoming TSL UMD data at the TCP or UDP port specified and updates Feedbacks and Variables accordingly.',
		},
		{
			type: 'number',
			id: 'port',
			width: 6,
			label: 'Listening Port',
			default: DEFAULT_PORT,
			min: 1,
			max: 65535,
			asInteger: true,
		},
		{
			type: 'static-text',
			id: 'linuxPrivilegedPortWarning',
			width: 12,
			label: 'Privileged Port Warning',
			value: `Ports below ${env.unprivilegedPortStart} are privileged on Linux, and Companion is not running as <code>root</code>, so binding this port will probably fail. Choose a higher port, or grant the Node.js binary the <code>CAP_NET_BIND_SERVICE</code> capability with <strong>setcap</strong> or <strong>authbind</strong>. Alternatively use <strong>iptables</strong> to redirect the privileged port to an unprivileged one.`,
			isVisibleExpression: privilegedPortWarningExpression(env),
		},
		{
			type: 'dropdown',
			id: 'porttype',
			width: 8,
			default: PORT_TYPE_CHOICES[1].id,
			label: 'Port Type',
			choices: PORT_TYPE_CHOICES,
		},
		{
			type: 'dropdown',
			id: 'protocol',
			width: 8,
			default: PROTOCOL_CHOICES[0].id,
			label: 'TSL Protocol Version',
			choices: PROTOCOL_CHOICES,
			tooltip: 'TSL 4.0 senders can use TSL 3.1: the 4.0 colour data is ignored',
		},
		{
			type: 'dropdown',
			id: 'tallyFormat',
			width: 8,
			default: TALLY_FORMAT_CHOICES[0].id,
			label: 'Tally Variables As',
			choices: TALLY_FORMAT_CHOICES,
			tooltip:
				'How the text, right and left tally variables give their colour. Button colour gives a number to use as a background or text colour. Off is black',
			isVisibleExpression: `$(options:protocol) === '${PROTOCOL_CHOICES[1].id}'`,
		},
		{
			type: 'textinput',
			id: 'allowedHosts',
			width: 6,
			label: 'Only Accept From',
			tooltip:
				'IP addresses of the senders to accept tally data from, separated by commas. Leave empty to accept data from any sender.',
			default: '',
			minLength: 0,
		},
		{
			type: 'textinput',
			id: 'filter',
			width: 6,
			label: 'Label Filter',
			tooltip: 'If the UMD label contains this text, remove it',
			default: ' (FSFC)',
		},
		{
			type: 'checkbox',
			id: 'verbose',
			width: 6,
			label: 'Enable Verbose Logging',
			tooltip: 'Logs every packet received',
			default: false,
		},
	]
}
