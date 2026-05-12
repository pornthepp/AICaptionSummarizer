(function (root) {
    const LANGUAGE_OPTIONS = [
        { value: 'Thai', label: 'Thai' },
        { value: 'English', label: 'English' },
        { value: 'Japanese', label: 'Japanese' },
        { value: 'Korean', label: 'Korean' },
        { value: 'Chinese', label: 'Chinese' },
        { value: 'Spanish', label: 'Spanish' },
        { value: 'French', label: 'French' },
        { value: 'German', label: 'German' },
        { value: 'Indonesian', label: 'Indonesian' },
        { value: 'Vietnamese', label: 'Vietnamese' }
    ];

    function getLanguageOptions() {
        return LANGUAGE_OPTIONS.map(language => ({ ...language }));
    }

    function normalizeLanguage(language) {
        const selected = LANGUAGE_OPTIONS.find(option => option.value === language);
        return selected ? selected.value : 'Thai';
    }

    function createLanguageInstruction(language) {
        return `Write the entire summary in ${normalizeLanguage(language)}. Keep Markdown format. The selected output language overrides any conflicting language instructions.`;
    }

    function createMarkdownFilename(date = new Date(), platform = 'udemy') {
        const stamp = date.toISOString().slice(0, 10);
        return `${platform}-summary-${stamp}.md`;
    }

    function buildSummaryPrompt(systemPrompt, transcriptText, language) {
        const selectedLanguage = normalizeLanguage(language);
        const languageInstruction = createLanguageInstruction(selectedLanguage);
        const transcript = String(transcriptText || '');
        const promptTemplate = String(systemPrompt || '').trim() || 'Transform the transcript into a polished Markdown lesson.';

        let prompt = promptTemplate
            .split('{{SUMMARY_LANGUAGE}}').join(selectedLanguage)
            .split('{{LANGUAGE_INSTRUCTION}}').join(languageInstruction)
            .split('{{SUBTITLE_TEXT}}').join(transcript);

        if (!promptTemplate.includes('{{LANGUAGE_INSTRUCTION}}')) {
            prompt = `${prompt}\n\n${languageInstruction}`;
        }

        if (!promptTemplate.includes('{{SUBTITLE_TEXT}}')) {
            prompt = `${prompt}\n\nTranscript:\n${transcript}`;
        }

        return prompt.trim();
    }

    function decodeHtmlEntities(text) {
        if (!text) return '';
        if (root.document) {
            const decoder = root.document.createElement('textarea');
            decoder.innerHTML = text;
            return decoder.value;
        }
        return text
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'");
    }

    function normalizeSubtitleText(text) {
        return decodeHtmlEntities(String(text || '').replace(/\s+/g, ' ').trim());
    }

    function selectYouTubeCaptionTrack(tracks = [], preferredLanguages = ['en', 'th']) {
        if (!Array.isArray(tracks) || tracks.length === 0) return null;

        for (const language of preferredLanguages) {
            const selected = tracks.find(track => {
                const code = String(track?.languageCode || '').toLowerCase();
                return code === language || code.startsWith(`${language}-`);
            });
            if (selected) return selected;
        }

        return tracks[0] || null;
    }

    function isPreferredLanguage(track, language) {
        const code = String(track?.languageCode || '').toLowerCase();
        return code === language || code.startsWith(`${language}-`);
    }

    function orderYouTubeCaptionTracks(tracks = [], preferredLanguages = ['en', 'th']) {
        if (!Array.isArray(tracks)) return [];

        const ordered = [];
        const seen = new Set();
        const addTrack = (track, index) => {
            if (!track) return;
            const key = track.baseUrl || `${track.languageCode || ''}:${track.name || ''}:${track.kind || ''}:${index}`;
            if (seen.has(key)) return;
            seen.add(key);
            ordered.push(track);
        };

        preferredLanguages.forEach(language => {
            tracks.forEach((track, index) => {
                if (isPreferredLanguage(track, language)) addTrack(track, index);
            });
        });
        tracks.forEach(addTrack);

        return ordered;
    }

    function createYouTubeCaptionRequestUrls(baseUrl) {
        if (!baseUrl) return [];
        try {
            const urls = [];
            const addUrl = (url) => {
                const text = url.toString();
                if (!urls.includes(text)) urls.push(text);
            };

            const json3Url = new URL(baseUrl);
            json3Url.searchParams.set('fmt', 'json3');
            addUrl(json3Url);

            const xmlUrl = new URL(baseUrl);
            xmlUrl.searchParams.delete('fmt');
            addUrl(xmlUrl);

            return urls;
        } catch (err) {
            return [baseUrl];
        }
    }

    async function findFirstYouTubeTranscript(tracks = [], fetchCaptionText, preferredLanguages = ['en', 'th']) {
        const fetchers = Array.isArray(fetchCaptionText) ? fetchCaptionText : [fetchCaptionText];
        if (fetchers.some(fetcher => typeof fetcher !== 'function')) {
            throw new TypeError('fetchCaptionText must be a function or an array of functions');
        }

        const orderedTracks = orderYouTubeCaptionTracks(tracks, preferredLanguages);
        for (const track of orderedTracks) {
            for (const url of createYouTubeCaptionRequestUrls(track?.baseUrl)) {
                for (const fetcher of fetchers) {
                    try {
                        const responseText = await fetcher(url, track);
                        const transcript = parseYouTubeCaptionResponse(responseText);
                        if (transcript) {
                            return { transcript, track, url };
                        }
                    } catch (err) {}
                }
            }
        }

        return { transcript: '', track: null, url: '' };
    }

    function getYouTubeVideoId(urlText) {
        try {
            const url = new URL(urlText);
            if (url.hostname === 'youtu.be') {
                return url.pathname.split('/').filter(Boolean)[0] || null;
            }
            if (url.hostname.endsWith('youtube.com')) {
                if (url.pathname === '/watch') return url.searchParams.get('v');
                if (url.pathname.startsWith('/shorts/')) {
                    return url.pathname.split('/').filter(Boolean)[1] || null;
                }
                if (url.pathname.startsWith('/embed/')) {
                    return url.pathname.split('/').filter(Boolean)[1] || null;
                }
            }
        } catch (err) {}
        return null;
    }

    function decodeXmlAttribute(value) {
        return decodeHtmlEntities(value || '');
    }

    function parseAttributes(attributeText) {
        const attributes = {};
        const pattern = /([:\w-]+)="([^"]*)"/g;
        let match;
        while ((match = pattern.exec(attributeText || '')) !== null) {
            attributes[match[1]] = decodeXmlAttribute(match[2]);
        }
        return attributes;
    }

    function parseYouTubeTimedTextTrackList(xmlText) {
        const tracks = [];
        const pattern = /<track\b([^>]*)\/?>/g;
        let match;
        while ((match = pattern.exec(xmlText || '')) !== null) {
            const attributes = parseAttributes(match[1]);
            if (!attributes.lang_code) continue;
            tracks.push({
                name: attributes.name || '',
                languageCode: attributes.lang_code,
                kind: attributes.kind || ''
            });
        }
        return tracks;
    }

    function parseYouTubeJson3Transcript(data) {
        const events = Array.isArray(data?.events) ? data.events : [];
        const text = events
            .map(event => {
                if (!Array.isArray(event?.segs)) return '';
                return event.segs.map(seg => seg?.utf8 || '').join('');
            })
            .filter(Boolean)
            .join(' ');

        return normalizeSubtitleText(text);
    }

    function stripXmlTags(text) {
        return String(text || '').replace(/<[^>]*>/g, '');
    }

    function parseYouTubeXmlTranscript(xmlText) {
        const captions = [];
        const pattern = /<text\b[^>]*>([\s\S]*?)<\/text>/g;
        let match;
        while ((match = pattern.exec(xmlText || '')) !== null) {
            captions.push(stripXmlTags(match[1]));
        }
        return normalizeSubtitleText(captions.join(' '));
    }

    function parseYouTubeCaptionResponse(responseText) {
        const text = String(responseText || '').trim();
        if (!text) return '';

        if (text.startsWith('{') || text.startsWith('[')) {
            try {
                return parseYouTubeJson3Transcript(JSON.parse(text));
            } catch (err) {
                return '';
            }
        }

        return parseYouTubeXmlTranscript(text);
    }

    function findYouTubeTranscriptParams(value, seen = new Set()) {
        if (!value || typeof value !== 'object') return null;
        if (seen.has(value)) return null;
        seen.add(value);

        if (value.getTranscriptEndpoint?.params) {
            return value.getTranscriptEndpoint.params;
        }

        if (Array.isArray(value)) {
            for (const item of value) {
                const found = findYouTubeTranscriptParams(item, seen);
                if (found) return found;
            }
            return null;
        }

        for (const child of Object.values(value)) {
            const found = findYouTubeTranscriptParams(child, seen);
            if (found) return found;
        }
        return null;
    }

    function getTextFromRuns(textObject) {
        if (!textObject) return '';
        if (typeof textObject.simpleText === 'string') return textObject.simpleText;
        if (Array.isArray(textObject.runs)) {
            return textObject.runs.map(run => run?.text || '').join('');
        }
        return '';
    }

    function collectTranscriptCueText(value, output = [], seen = new Set()) {
        if (!value || typeof value !== 'object') return output;
        if (seen.has(value)) return output;
        seen.add(value);

        if (value.transcriptCueRenderer?.cue) {
            const cueText = getTextFromRuns(value.transcriptCueRenderer.cue);
            if (cueText) output.push(cueText);
        }

        if (Array.isArray(value)) {
            value.forEach(item => collectTranscriptCueText(item, output, seen));
            return output;
        }

        Object.values(value).forEach(child => collectTranscriptCueText(child, output, seen));
        return output;
    }

    function parseYouTubeTranscriptRenderer(data) {
        return normalizeSubtitleText(collectTranscriptCueText(data).join(' '));
    }

    function buildYouTubeTranscriptServiceUrl(videoUrl, language = 'en') {
        const url = new URL('https://youtubetranscript.video/api/transcript/segments');
        url.searchParams.set('url', videoUrl);
        url.searchParams.set('language', language || 'en');
        return url.toString();
    }

    function parseTranscriptServiceItems(items) {
        if (!Array.isArray(items)) return '';
        return normalizeSubtitleText(
            items
                .map(item => item?.text || '')
                .filter(Boolean)
                .join(' ')
        );
    }

    function parseYouTubeTranscriptServiceResponse(data) {
        return parseTranscriptServiceItems(data?.transcript) || parseTranscriptServiceItems(data?.subtitles);
    }

    const api = {
        buildSummaryPrompt,
        buildYouTubeTranscriptServiceUrl,
        createLanguageInstruction,
        createMarkdownFilename,
        findFirstYouTubeTranscript,
        findYouTubeTranscriptParams,
        getYouTubeVideoId,
        getLanguageOptions,
        normalizeLanguage,
        normalizeSubtitleText,
        parseYouTubeCaptionResponse,
        parseYouTubeJson3Transcript,
        parseYouTubeTimedTextTrackList,
        parseYouTubeTranscriptServiceResponse,
        parseYouTubeTranscriptRenderer,
        parseYouTubeXmlTranscript,
        selectYouTubeCaptionTrack
    };

    root.UdemySummaryUtils = api;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : window);
