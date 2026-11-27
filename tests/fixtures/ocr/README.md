# OCR text fixtures

Tesseract output (English, page rendered at 150 dpi greyscale) for every page of the four sample policies in
`data/reference/sample-policies/`. Produced once with `pdftoppm` + `tesseract` and committed so tests can exercise
quote verification against real, noisy OCR text without needing OCR tools installed.

File name: `<sample>-<page>.txt` (page number zero-padded to two digits for PDFs with 10+ pages).
The production app OCRs at 200 dpi, so live OCR text is usually a little cleaner than these fixtures.
