# Consent for the house model photo

The app has one public reference photo, the "house model". Every visitor can
see it, and visitors without their own photo can use it for try-ons. The
person in the photo gives consent here before the photo goes into the repo.

## What the photo is used for

- It is stored in the repo as `seed/house-model.jpg` and in the app as
  `models/house.jpg` (JPEG, at most 1600 px on the long side, metadata
  removed).
- It is shown to every visitor of the app on the catalogue screen.
- It is sent to the Clothsy AI try-on API to make try-on images. The
  try-on images of one run on this photo are pinned and shown to every
  visitor as the example run.
- It is sent to the OpenAI API to check the photo and the try-on results.
- It stays in the repo until the person below asks for it to be removed.
  Removal: delete `seed/house-model.jpg`, `seed/house-model.json`,
  `seed/pinned-run.json` and `seed/results/`, and delete the `data/` folder
  on the server.

## Consent

I am the person in the house model photo. I am an adult. I agree that the
photo is used as described above.

Name:

Date (YYYY-MM-DD):

## For the role that adds the photo

After the name and date above are filled in, write
`seed/house-model.json` as `{"consentAt": "<date>T00:00:00.000Z"}` with that
date, next to `seed/house-model.jpg`. Without that file the app creates no
house model and logs "house model has no consent record".

This project was built with the help of AI tools.
