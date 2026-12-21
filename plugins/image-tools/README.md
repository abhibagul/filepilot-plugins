# Image tools for FilePilot

Smaller and converted copies of images, made on your computer: the images are not sent
anywhere, and the originals are never changed. Copies are saved next to the originals.

## Right-click images or folders

**Image tools** is in the right-click menu with its icon. With images selected it is also the
toolbar's plugin button, and its commands are buttons in the preview sidebar.

- **Resize or convert…** asks first, showing the image's pixels and size: the size as tiles that
  say what it becomes (web pages, large screens, thumbnail, the same, or your own width and
  height), the kind (the same, WebP, JPEG or PNG), the quality on a slider, and under More options
  the name of the copies. It remembers what you chose last time.
- **Make web-sized copies**: longest side 1600 px (Settings), `photo.jpg` → `photo-web.jpg`.
- **Convert to WebP**: the same size, `photo.jpg` → `photo.webp`.
- **Make thumbnails**: longest side 400 px (Settings), `photo.jpg` → `photo-thumb.jpg`.
- **Show image sizes**: the pixels and file size of each image, biggest first, with the ones
  worth making smaller marked.

On a folder they work on every image in it and in the folders inside (not hidden ones), skip
images that already have the copy, and never make copies of copies. Many images get a progress
bar with **Stop**. When they finish you see how much smaller the copies are, and which images
failed and why.

At the same width and height a copy is never a bigger file (Settings): an image that is already
small is copied as it is, and a copy in another kind that would be bigger is not saved. A resized
copy is always saved, and marked when it came out bigger (PNG photos often do: WebP is smaller).
Thumbnails are always made.

## Workflow blocks

- **Resize an image**: one image, e.g. inside **For each file like \*.jpg**.
- **Resize the images in a folder**: every image in a folder, e.g. before a **Sync** uploads it.
  Images that already have their copy are skipped, so it can run every time.
- **Check image sizes**: finds images over a size in pixels or KB, and warns or stops the
  workflow before they are uploaded. It changes nothing, so it also runs in test runs.

## Good to know

- JPEG, PNG, WebP, AVIF, GIF (first frame) and BMP. Copies are JPEG, PNG or WebP: with “the
  same kind”, GIF and BMP become PNG and AVIF becomes WebP.
- Phone photos come out the right way up. Copies carry no camera details or location.
- Files on servers work too: the image is read from the server and the copy saved back next to it.
- **Plugins → Image tools → Test settings** says which kinds this computer can save (Safari's
  engine on older macOS cannot save WebP).

## Permissions

- **Read the files you run it on**: the images and folders you chose, or the ones in a step.
- **Save files next to them**: the copies, in the same folders.

No internet access.

Icon: “Edit Image” in the 3D Fluency style by [Icons8](https://icons8.com).
