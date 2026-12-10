# TSL Products UMD Listener

This module will allow you to listen for incoming TSL UMD data from your video switcher and set tally states on your Companion Buttons.

Requires Companion 5.1 or later.

## Configuration

- Enter the listening port that Companion should use to listen for the incoming data.
- Select whether to listen via TCP or UDP.
- Select the Protocol Version to use. A TSL 4.0 sender works with TSL 3.1 selected: its 4.0 colour data is ignored.
- **Only Accept From**: the IP addresses of the senders to accept, separated by commas. Leave it empty to accept any sender. Hostnames are not looked up. Over TCP, a connection from any other address is refused.
- **Label Filter**: text removed from every label, wherever it appears.

Over UDP, several connections can listen on the same port. Each receives everything sent to it, so give each one the address of its own sender in **Only Accept From**. A TCP port can't be shared.

On Linux, ports below 1024 are privileged. If Companion is not running as `root`, the configuration shows a warning when you choose one, as listening on it will probably fail.

## Protocols

- **TSL 3.1**: tallies 1 to 4 and the 16 character label for addresses 0 to 126. Over TCP, messages may arrive split or joined; each is read whole.
- **TSL 5.0**: every display message in a packet is read, as is Unicode (UTF-16) text. Over TCP the DLE/STX wrapper is expected, as the spec has it, but an unwrapped stream is read too. Over UDP either is accepted. A message to the broadcast index (65535) updates every address already received. The screen number is not used, so the same index on two screens is the same address here.

For TSL 5.0, the text tally sets PVW and PGM: red is PGM, green is PVW, and amber is both. Tallies 3 and 4 stay off.

## Actions

This module inherently has no actions. If you wish to perform an action based on a tally state change, use a Trigger.

## Variables

- `module_state`
- For each address received:
  - `tally_X_label`
  - `tally_X_pvw` and `tally_X_pgm`, the same as tallies 1 and 2 (`True` / `False`)
  - `tally_X_tally1` to `tally_X_tally4` (`True` / `False`)
  - TSL 5.0 only: `tally_X_rh_tally`, `tally_X_text_tally`, `tally_X_lh_tally` (0 off, 1 red, 2 green, 3 amber), `tally_X_brightness` (0 to 3), `tally_X_reserved` and `tally_X_control_data`

## Feedbacks

- Set button to color if address `x` Tally `y` (1-4) is this state (On/Off). Tally 1 is PVW and tally 2 is PGM.

## Presets

- A button for each address received: the label from its variable, green on PVW and red on PGM.
