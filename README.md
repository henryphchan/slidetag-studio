# SlideTag Studio

Design twelve slides for a **Kodak SlideTag** (the 1.54" six-colour e-ink keychain) by describing them to Claude,
then send them to the tag over Bluetooth straight from your phone.

- **Ask Claude:** describe a frame ("a ray-traced chrome key on a chequerboard at sunset") and Claude writes the drawing
  code. Remix any frame, including the built-in ones.
- **Darkroom presets:** film-box cover, split-flap prayer board, barometer with the day's forecast, optical illusions,
  photos and headlines.
- **Made for the panel:** artwork is dithered against the panel's real inks, text stays crisp, and the renderer targets
  at most 15 transfer pages (18,165 bytes) per frame.
- **One tap to send:** all frames go to the tag in one Bluetooth connection, the same way the Kodak app sends a slideshow.

## Use it

1. Open the page in a browser with Web Bluetooth: **Bluefy** on iPhone, or **Chrome** on Mac, Android or Windows.
   (Safari and other iPhone browsers can't use Bluetooth.)
2. Settings: your name, the label for the film edge, your place (for weather and prayer times), and your
   [Anthropic API key](https://console.anthropic.com/) if you want to design frames by prompt.
3. Close the Kodak Memory Link app, press the tag's button, tap **Send to keys** and pick the tag (`MS01-Find My`).

**Sending replaces every photo on the tag.** Find My pairing is not touched.

To add a photo, select a slide, choose **Photo** under **Darkroom presets**, and pick an image. Drag the
preview or use the arrow keys to position the crop, then adjust **Zoom** if needed. **Use photo** crops
and resizes it to 240 × 240 pixels without the film frame, or 240 × 200 pixels with the film frame on.

Choose **Name Badge** under **Darkroom presets** to add a name, phone number, email, and notes to a slide.
Pick a font and background colour from the six display inks, then select **Use badge**. To edit it later,
select the same slide and open **Name Badge** again.

Drag a slide's grip to another position in the film strip. Hold it near either edge to scroll to more slots.
With a keyboard, focus a slide and press **Shift + Left Arrow** or **Shift + Right Arrow**.
The slides in between shift by one slot, and the new order is saved for the next send to the tag.

## Privacy

Everything runs in your browser. The API key and settings live in this browser's local storage and are sent only to
Anthropic (for prompts) and Open-Meteo (for the forecast: latitude and longitude only). Frame code written by Claude runs
in a Web Worker, which never sees the key.

## How it works

The tag speaks a small protocol over one Bluetooth LE service (`00002760-08c2-11e1-9073-0e8ac72e1001`):

| Step | Bytes |
|---|---|
| Command | `"XTE" 01 <len> <checksum> <cmd> <params>` |
| Image page | `"XTE" 02 <len16> <checksum> <pages> <index> <up to 1211 bytes>` |
| Reply | `"XTE" 04 <len> <checksum> <cmd> <FF = ok>` then a bitmap of received pages |

A slide is an `XTEK` file: 240×240 pixels at two per byte (black 0, white 1, yellow 2, red 3, blue 5, green 6), each half
run-length encoded. A slideshow send is: clock sync (`07`), play in order (`1C`), delete all (`1B` mode 3 action 5), then
for each slot: clear space (`01`), the pages, and save (`1B` mode 3, action 2, or 1 for the last, which is shown).
`js/protocol.js` has the details.

## Not affiliated

Not made by, affiliated with or endorsed by Kodak or Reto. "Kodak" and "SlideTag" are their trademarks, used only to say
what this works with. Use at your own risk.

## Licence

MIT. Prayer times use [adhan-js](https://github.com/batoulapps/adhan-js) (MIT, `vendor/adhan-LICENSE`).
