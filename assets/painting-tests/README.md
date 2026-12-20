# Shipped style test paintings

Test paintings of the default AI Painting Mode styles on the four default example spots
(`src/main/utils/paintingExamples.ts`). The style editor shows them until the streamer paints
their own, so the defaults can be compared without paying for them.

Layout (same as `<userData>/painting-tests`, which the style editor writes):

    <styleId>/example-<n>.jpg    the painting
    <styleId>/example-<n>.json   prompt, instructions, seconds, cost, mediaType, createdAt

To refresh them: in the style editor, load the 4 default spots, reset to the default styles,
click "Test all styles", then copy `<userData>/painting-tests` over this folder.
Packaged builds get this folder as `resources/painting-tests` (see `extraResource` in
`forge.config.ts`).
