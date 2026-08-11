# TidyGPT

A Chrome extension that helps you bulk archive ChatGPT conversations directly from the ChatGPT interface.

## Features

- **Seamless Integration**: Adds a "Tidy" button directly next to the "Chats" text on ChatGPT
- **Bulk Archiving**: Select and archive multiple conversations at once
- **Smart Selection**: Click individual conversations or hold Shift to select multiple
- **Visual Feedback**: Clear instructions and success messages
- **No Popup Required**: All functionality is integrated directly into the ChatGPT website

## How to Use

1. **Install the Extension**: Load the extension into Chrome
2. **Navigate to ChatGPT**: Go to chat.openai.com or chatgpt.com
3. **Click "Tidy"**: Find the purple "Tidy" button next to "Chats" in the sidebar
4. **Select Conversations**: 
   - Click on conversations to select them
   - Hold Shift + click to select multiple conversations in a range
5. **Archive**: Click "Archive Selected" to bulk archive your selected conversations

## Installation

### For Development
1. Download or clone this repository
2. Open Chrome and go to `chrome://extensions/`
3. Enable "Developer mode" in the top right
4. Click "Load unpacked" and select the folder containing the extension files
5. Navigate to ChatGPT and you should see the "Tidy" button

### For Users
1. The extension will be available on the Chrome Web Store (when published)
2. Click "Add to Chrome" to install
3. Navigate to ChatGPT to start using

## Technical Details

- **Manifest Version**: 3
- **Permissions**: Requires access to ChatGPT domains and basic Chrome APIs
- **Content Scripts**: Injects functionality directly into the ChatGPT interface
- **Archiving Method**: Uses ChatGPT's native archive functionality

## Files Structure

- `manifest.json` - Extension configuration
- `tidyButton.js` - Main functionality for the Tidy button
- `addCheckboxes.js` - Handles checkbox creation and selection
- `bulkArchiveConversations.js` - Handles the archiving process
- `globals.js` - Global variables and selectors
- `utils.js` - Utility functions
- `background.js` - Background service worker

## Privacy

- The extension only operates on ChatGPT domains
- No data is collected or transmitted
- All archiving is done through ChatGPT's official API

## Support

For issues or feature requests, please create an issue in the repository.

## License

This project is based on the original ChatGPT Bulk Delete extension and has been modified for archiving functionality. 