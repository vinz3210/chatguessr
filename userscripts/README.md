# Userscripts

Standalone scripts for the normal GeoGuessr website. They don't need ChatGuessr.

## GeoGuessr AI Painting

Play classic singleplayer NMPZ games on an AI-painted version of the Street View.

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Open [geoguessr-ai-painting.user.js](https://raw.githubusercontent.com/vinz3210/chatguessr/master/userscripts/geoguessr-ai-painting.user.js) and confirm the installation.
3. Open a map on GeoGuessr, pick **Single** and **NMPZ**, and switch on **AI Painting** next to the time limit. The first time it asks for an [OpenRouter API key](https://openrouter.ai/keys).

The script copies the picture that is already on the screen. It doesn't read the round's coordinates, GeoGuessr's API or Google's Street View objects, so it can't start painting the next round early. GeoGuessr does check its pages for scripts, and whether it tolerates this one is not known.

The default styles match ChatGuessr's AI Painting Mode (`src/main/utils/paintingStyles.ts`).
