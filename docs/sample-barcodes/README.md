# Sample barcodes

Pictures of real product barcodes, for trying the barcode scanner on a device without a camera.
All four products are in Open Food Facts, so the lookup finds them.

| Picture | Product | Barcode | Kind |
|---|---|---|---|
| `coca-cola-original-5449000000996.png` | Coca-Cola Original | 5449000000996 | EAN-13 |
| `nutella-3017620422003.png` | Nutella | 3017620422003 | EAN-13 |
| `thai-peanut-noodle-kit-737628064502.png` | Thai peanut noodle kit | 737628064502 | UPC-A |
| `red-bull-energy-drink-90162602.png` | Red Bull Energy Drink | 90162602 | EAN-8 |

## How to use them

1. Open the app and go to the Food tab.
2. Choose Add food, then Scan.
3. Choose "Choose a picture" and pick one of these files. On a computer you can also drop the
   file onto the scanner, or copy the picture and paste it into the page.

The picture is read on the device and is never uploaded. The app then looks the barcode up and
shows the product, the same as after a camera scan.

A UPC-A barcode has 12 digits. The scanner reports it with a zero in front (0737628064502),
which is the same product.

Any other picture of a product barcode works the same way: a photo of a package, a screenshot,
or a picture saved from the web.

## Where they come from

The bars were drawn on this computer from the digits, with the barcode writer of the `zxing-wasm`
package that the scanner already uses. Nothing was downloaded.
