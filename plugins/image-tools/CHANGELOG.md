# Changes

## 1.1.1

- **AVIF images** are measured too: Image info and the size check give their width and height (before: "size unknown", and never too big).
- A folder inside that cannot be read (no permission) is left out and said; before, it stopped the whole run.
- What is added to a copy's name may not hold / \ or .., so a copy is always saved next to its original.
- Counts of 1,000 or more are written with a thousands separator (2,500 images); sizes of a gigabyte or more in GB.
- Its code is now made of modules (in `src/`), built into the one file FilePilot runs.

## 1.1.0

- **Resize or convert…** shows the image's pixels and size and asks with tiles that say what each size becomes, buttons for the kind, a quality slider and More options; it remembers your choice.
- Each command has its own icon, under **Image tools** in the right-click menu.
- **Folders**: right-click a folder to do every image in it and the folders inside; images that already have their copy, and copies, are skipped.
- **Progress with Stop** for many images, and a result with how much smaller the copies are and what failed.
- **Never a bigger file at the same size**: a small image is copied as it is; a copy in another kind that would be bigger is not saved. Resized copies that came out bigger are marked.
- **Show image sizes**: pixels and file size of each image, the heavy ones marked.
- **Workflow blocks**: Resize the images in a folder (runs every time, does only new images) and Check image sizes (warns or stops the workflow; runs in test runs).
- Phone photos come out the right way up; AVIF and JFIF images are read too.
- A computer that cannot save WebP says so, instead of saving a PNG named .webp; **Test settings** says which kinds it can save.
- Its own icon.
- Needs FilePilot 0.7.0.

## 1.0.0

- Make web-sized copies, Convert to WebP, Make thumbnails; the workflow step Resize an image.
