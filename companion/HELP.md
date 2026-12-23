# TSL Products UMD Listener

This module will allow you to listen for incoming TSL UMD data from your video switcher and set tally states on your Companion Buttons.

Requires Companion 5.1 or later.

## Configuration

- Enter the listening port that Companion should use to listen for the incoming data.
- Select whether to listen via TCP or UDP.
- Select the Protocol Version to use. A TSL 4.0 sender works with TSL 3.1 selected: its 4.0 colour data is ignored.
- **Tally Variables As** (TSL 5.0 only): how the text, right and left tally variables give their colour. See [Tally formats](#tally-formats).
- **Only Accept From**: the IP addresses of the senders to accept, separated by commas. Leave it empty to accept any sender. Hostnames are not looked up. Over TCP, a connection from any other address is refused.
- **Label Filter**: text removed from every label, wherever it appears.

Over UDP, several connections can listen on the same port. Each receives everything sent to it, so give each one the address of its own sender in **Only Accept From**. A TCP port can't be shared.

On Linux, ports below 1024 are privileged. If Companion is not running as `root`, the configuration shows a warning when you choose one, as listening on it will probably fail.

## Protocols

- **TSL 3.1**: tallies 1 to 4 and the 16 character label for addresses 0 to 126. Over TCP, messages may arrive split or joined; each is read whole.
- **TSL 5.0**: every display message in a packet is read, as is Unicode (UTF-16) text. Over TCP the DLE/STX wrapper is expected, as the spec has it, but an unwrapped stream is read too. Over UDP either is accepted. Each display is identified by its screen and its address (the protocol calls it the index), so the same address on two screens is two displays. It has a text, a right and a left tally, each off, red, green or amber, and a brightness.

The two protocols have their own variables, feedbacks and presets, and only those of the protocol selected are available.

### TSL 5.0 broadcasts

- Address 65535 updates every address already received on that screen.
- Screen 65535 updates that address on every screen it has been received on. It is also kept as screen 65535, for senders that use no other screen.

### Upgrading a TSL 5.0 connection to 4.0

Earlier versions ignored the screen, and read the text tally as PVW and PGM.

- **Variables have new names, and must be changed by hand** wherever buttons, triggers or expressions use them. `tally_X_label` is now `screen_S_tally_X_label`, and the tally and brightness variables likewise. In place of `tally_X_pgm`, check whether `screen_S_tally_X_text_tally` is 1 or 3 (with **Tally Variables As** set to Number), and in place of `tally_X_pvw`, 2 or 3. `tally_X_tally1` to `tally_X_tally4`, `tally_X_reserved` and `tally_X_control_data` have been removed.
- **Feedbacks are converted**, to the text tally on screen 0. If your sender uses another screen, change it in each feedback.
- **Buttons made from presets** have their feedbacks converted, but their text uses the old label variable, so change that or place the preset again.

TSL 3.1 connections are not affected.

## Actions

This module inherently has no actions. If you wish to perform an action based on a tally state change, use a Trigger.

## Variables

- `module_state`
- `last_message_timestamp`: when the last tally message arrived, in UTC, such as `2026-12-23T03:05:13.123Z`
- `last_message_host`: the IP address it came from
- `last_message_data`: the message as a JSON object, in the same form as the Tally Data feedbacks give. For TSL 5.0, its tallies are in the format set by **Tally Variables As**.

These update with every message, even one that changes nothing, and are empty until the first. Where a packet holds several, they give the last. For the number of seconds since the last message, use `(unixNow() - parseDate($(tslumd-listener:last_message_timestamp))) / 1000`. A field of the data is read with a dot, as in `$(tslumd-listener:last_message_data)?.label`.

TSL 3.1, for each address `X` received:

- `tally_X_label`
- `tally_X_tally1` to `tally_X_tally4` (`True` / `False`)
- `tally_X_pvw` and `tally_X_pgm`, the same as tallies 1 and 2

TSL 5.0, for each address `X` received on screen `S`:

- `screen_S_tally_X_label`
- `screen_S_tally_X_text_tally`, `screen_S_tally_X_rh_tally` and `screen_S_tally_X_lh_tally`, in the format set by **Tally Variables As** in the configuration
- `screen_S_tally_X_brightness` (0 to 3)

### Tally formats

A TSL 5.0 tally can be given as:

| Format        | Off   | Red   | Green   | Amber   |
| ------------- | ----- | ----- | ------- | ------- |
| Number        | 0     | 1     | 2       | 3       |
| Name          | `off` | `red` | `green` | `amber` |
| Button colour | black | red   | green   | amber   |

Button colour is a number to use as a button's background or text colour. For example, set the background to the expression `$(tslumd-listener:screen_0_tally_1_text_tally)`, with your connection's label in place of `tslumd-listener`.

## Feedbacks

- **Show Tally State On Button** (TSL 3.1): whether tally 1 to 4 of an address is on or off. Tally 1 is PVW and tally 2 is PGM.
- **Show TSL 5.0 Tally Colour On Button** (TSL 5.0): whether the text, right or left tally of an address on a screen is any of the colours selected. For program select red and amber, and for preview green and amber.

Both are false for a display not yet received.

Two more give everything known about a display as a JSON object, or null if it has not been received. They can be used wherever Companion takes a feedback's value, such as a local variable on a button. Read one field of it in an expression with a dot: `$(local:tally)?.label`.

- **Tally Data** (TSL 3.1), for an address: `{ "address": 1, "label": "CAM 1", "tally1": false, "tally2": true, "tally3": false, "tally4": false }`
- **TSL 5.0 Tally Data**, for an address on a screen: `{ "screen": 0, "address": 1, "label": "CAM 1", "text_tally": 1, "rh_tally": 1, "lh_tally": 1, "brightness": 3 }`. **Tallies As** sets the [format](#tally-formats) of the three tallies, separately from the variables. With Button colour, and the result in a local variable called `tally`, set a button's background to the expression `$(local:tally)?.text_tally ?? 0`.

## Presets

- TSL 3.1: a button for each address received, with the label from its variable, green on PVW and red on PGM.
- TSL 5.0: a button for each address received, in a group per screen. The label is in the colour of the text tally, or white when that is off. The squares in the lower left and lower right corners are in the colours of the left and right tallies, and don't show when those are off. To show another display, change the button's `screen` and `address` local variables. `text_size` sets the size of the label, as a percentage of the height of its area. A label too long to fit is shrunk.

The two squares are also available as an element, **TSL 5.0 Tally Corners**, to add to your own buttons. Give it the colours from a **TSL 5.0 Tally Data** feedback with **Tallies As** set to Button colour.
