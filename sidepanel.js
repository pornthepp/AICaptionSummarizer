document.addEventListener('DOMContentLoaded', () => {
    const settingsBtn = document.getElementById('settings-btn');
    const settingsPanel = document.getElementById('settings-panel');
    const apiKeyInput = document.getElementById('api-key');
    const modelNameInput = document.getElementById('model-name');
    const summaryLanguageSelect = document.getElementById('summary-language');
    const checkModelsBtn = document.getElementById('check-models-btn');
    const modelListDiv = document.getElementById('model-list');
    const saveKeyBtn = document.getElementById('save-key');
    const summarizeBtn = document.getElementById('summarize-btn');
    const fetchSubtitlesBtn = document.getElementById('fetch-subtitles-btn');
    const closeSettingsBtn = document.getElementById('close-settings-btn');
    const providerSelect = document.getElementById('provider-select');
    const app = document.getElementById('app');
    const copyBtn = document.getElementById('copy-btn');
    const exportMdBtn = document.getElementById('export-md-btn');
    const fullpageBtn = document.getElementById('fullpage-btn');
    const resetBtn = document.getElementById('reset-btn');
    const retryBtn = document.getElementById('retry-btn');

    const platformUdemyBtn = document.getElementById('platform-udemy');
    const platformYoutubeBtn = document.getElementById('platform-youtube');
    let currentPlatform = 'udemy';

    const initialView = document.getElementById('initial-view');
    const loadingView = document.getElementById('loading-view');
    const resultView = document.getElementById('result-view');
    const errorView = document.getElementById('error-view');

    const summaryContent = document.getElementById('summary-content');
    const errorMsg = document.getElementById('error-msg');
    const loadingText = document.getElementById('loading-text');

    let currentSummaryRaw = ''; // Store raw text for copying

    const {
        buildSummaryPrompt,
        buildYouTubeTranscriptServiceUrl,
        createMarkdownFilename,
        findFirstYouTubeTranscript,
        getYouTubeVideoId,
        getLanguageOptions,
        normalizeLanguage,
        parseYouTubeTranscriptServiceResponse,
        parseYouTubeTranscriptRenderer,
        parseYouTubeTimedTextTrackList,
        selectYouTubeCaptionTrack
    } = window.UdemySummaryUtils;

    getLanguageOptions().forEach(language => {
        const option = document.createElement('option');
        option.value = language.value;
        option.textContent = language.label;
        summaryLanguageSelect.appendChild(option);
    });

    // Load Settings
    chrome.storage.sync.get(['geminiApiKey', 'geminiModel', 'summaryLanguage', 'aiProvider'], (result) => {
        if (result.geminiApiKey) {
            apiKeyInput.value = result.geminiApiKey;
        } else {
            toggleSettings();
        }
        if (result.aiProvider) {
            providerSelect.value = result.aiProvider;
        }
        if (result.geminiModel) {
            modelNameInput.value = result.geminiModel;
        }
        summaryLanguageSelect.value = normalizeLanguage(result.summaryLanguage);
    });

    // Event Listeners
    settingsBtn.addEventListener('click', toggleSettings);
    saveKeyBtn.addEventListener('click', saveSettings);
    checkModelsBtn.addEventListener('click', checkModels);
    document.getElementById('test-api-btn')?.addEventListener('click', testConnection);
    summarizeBtn.addEventListener('click', startSummarization);
    fetchSubtitlesBtn.addEventListener('click', fetchSubtitles);
    if (closeSettingsBtn) closeSettingsBtn.addEventListener('click', toggleSettings);
    copyBtn.addEventListener('click', copyToClipboard);
    exportMdBtn.addEventListener('click', exportMarkdown);
    fullpageBtn.addEventListener('click', openFullPage);
    resetBtn.addEventListener('click', resetView);
    retryBtn.addEventListener('click', resetView);

    setCopyEnabled(false);

    function setPlatform(platform) {
        currentPlatform = platform;
        if (platform === 'udemy') {
            platformUdemyBtn.classList.add('is-on');
            platformYoutubeBtn.classList.remove('is-on');
        } else {
            platformYoutubeBtn.classList.add('is-on');
            platformUdemyBtn.classList.remove('is-on');
        }
    }

    platformUdemyBtn.addEventListener('click', () => setPlatform('udemy'));
    platformYoutubeBtn.addEventListener('click', () => setPlatform('youtube'));

    function toggleSettings() {
        settingsPanel.classList.toggle('hidden');
        modelListDiv.classList.add('hidden'); // query fresh on new open
    }

    // Get selected provider from dropdown
    function getProvider() {
        return providerSelect ? providerSelect.value : 'gemini';
    }

    async function checkModels() {
        const key = apiKeyInput.value.trim();
        const freeOnly = document.getElementById('free-only-filter')?.checked || false;
        if (!key) {
            modelListDiv.textContent = 'Please enter API Key first.';
            modelListDiv.classList.remove('hidden');
            return;
        }

        modelListDiv.textContent = 'Loading models...';
        modelListDiv.classList.remove('hidden');

        const provider = getProvider();

        try {
            let models = [];

            if (provider === 'gemini') {
                const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${key}`);
                if (!response.ok) {
                    const err = await response.json();
                    throw new Error(err.error?.message || 'Failed to fetch models');
                }
                const data = await response.json();
                models = data.models
                    .filter(m => m.supportedGenerationMethods && m.supportedGenerationMethods.includes('generateContent'))
                    .map(m => ({ id: m.name.replace('models/', ''), free: true }))
                    .sort((a, b) => a.id.localeCompare(b.id));
            } else if (provider === 'openrouter') {
                const response = await fetch('https://openrouter.ai/api/v1/models');
                if (!response.ok) {
                    const err = await response.json();
                    throw new Error(err.error?.message || 'Failed to fetch models');
                }
                const data = await response.json();
                models = data.data
                    .map(m => ({
                        id: m.id,
                        free: m.id.includes(':free') || (m.pricing && parseFloat(m.pricing.prompt || '1') === 0 && parseFloat(m.pricing.completion || '1') === 0)
                    }))
                    .sort((a, b) => a.id.localeCompare(b.id));
            } else if (provider === 'groq') {
                const response = await fetch('https://api.groq.com/openai/v1/models', {
                    headers: { 'Authorization': `Bearer ${key}` }
                });
                if (!response.ok) {
                    const err = await response.json();
                    throw new Error(err.error?.message || 'Failed to fetch models');
                }
                const data = await response.json();
                models = data.data
                    .map(m => ({ id: m.id, free: true }))
                    .sort((a, b) => a.id.localeCompare(b.id));
            } else if (provider === 'openai') {
                const response = await fetch('https://api.openai.com/v1/models', {
                    headers: { 'Authorization': `Bearer ${key}` }
                });
                if (!response.ok) {
                    const err = await response.json();
                    throw new Error(err.error?.message || 'Failed to fetch models');
                }
                const data = await response.json();
                models = data.data
                    .filter(m => m.id.startsWith('gpt-') || m.id.startsWith('o') || m.id.startsWith('chatgpt'))
                    .map(m => ({ id: m.id, free: false }))
                    .sort((a, b) => a.id.localeCompare(b.id));
            } else if (provider === 'anthropic') {
                // Anthropic doesn't have a list-models endpoint, provide known models
                models = [
                    { id: 'claude-sonnet-4-20250514', free: false },
                    { id: 'claude-3-5-haiku-20241022', free: false },
                    { id: 'claude-3-5-sonnet-20241022', free: false },
                    { id: 'claude-3-opus-20240229', free: false },
                    { id: 'claude-3-haiku-20240307', free: false },
                ];
            }

            // Apply free filter
            if (freeOnly) {
                models = models.filter(m => m.free);
            }

            if (models.length === 0) {
                modelListDiv.textContent = freeOnly ? 'No free models found.' : 'No models found.';
            } else {
                const countLabel = freeOnly ? `${models.length} free models` : `${models.length} models`;
                modelListDiv.innerHTML = `<div style="margin-bottom:4px;font-weight:600;color:var(--ink-3);font-size:10px;text-transform:uppercase;letter-spacing:.06em;">${provider} · ${countLabel}</div>`;
                models.forEach(m => {
                    const div = document.createElement('div');
                    div.style.cursor = 'pointer';
                    div.style.padding = '3px 0';
                    div.style.display = 'flex';
                    div.style.alignItems = 'center';
                    div.style.gap = '6px';
                    div.innerHTML = `<span style="flex:1">${m.id}</span>${m.free ? '<span style="font-size:9px;padding:1px 5px;border-radius:99px;background:var(--accent-soft);color:var(--accent);font-weight:600;">FREE</span>' : ''}`;
                    div.title = 'Click to use this model';
                    div.onclick = () => {
                        modelNameInput.value = m.id;
                        modelListDiv.classList.add('hidden');
                    };
                    div.onmouseover = () => div.style.color = 'var(--accent)';
                    div.onmouseout = () => div.style.color = 'var(--ink)';
                    modelListDiv.appendChild(div);
                });
            }
        } catch (e) {
            modelListDiv.textContent = 'Error: ' + e.message;
        }
    }

    function saveSettings() {
        const key = apiKeyInput.value.trim();
        let model = modelNameInput.value.trim();
        const provider = getProvider();

        // Remove 'models/' prefix if present
        if (model.startsWith('models/')) {
            model = model.replace(/^models\//, '');
            modelNameInput.value = model;
        }

        if (key) {
            chrome.storage.sync.set({
                geminiApiKey: key,
                geminiModel: model,
                aiProvider: provider,
                summaryLanguage: normalizeLanguage(summaryLanguageSelect.value)
            }, () => {
                toggleSettings();
            });
        }
    }


    function parseApiError(errData, defaultMsg) {
        let msg = errData?.error?.message || defaultMsg;
        if (errData?.error?.metadata?.raw) {
            try {
                const raw = JSON.parse(errData.error.metadata.raw);
                if (raw.error?.message) {
                    msg += ` (Upstream: ${raw.error.message})`;
                }
            } catch (e) {}
        }
        return msg;
    }

    async function testConnection() {
        const key = apiKeyInput.value.trim();
        const model = modelNameInput.value.trim();
        const provider = getProvider();
        const testBtn = document.getElementById('test-api-btn');
        const testResult = document.getElementById('test-result');

        if (!key) {
            testResult.textContent = 'Please enter an API Key first.';
            testResult.style.color = '#d03050';
            testResult.classList.remove('hidden');
            return;
        }
        if (!model) {
            testResult.textContent = 'Please select a model first.';
            testResult.style.color = '#d03050';
            testResult.classList.remove('hidden');
            return;
        }

        testBtn.disabled = true;
        testBtn.innerHTML = '<span style="width:12px;height:12px;border:2px solid currentColor;border-bottom-color:transparent;border-radius:50%;display:inline-block;animation:spin 1s linear infinite;"></span> Testing...';
        testResult.classList.add('hidden');

        try {
            // Test connection by asking the model to say "Hello"
            // Temporarily replace callGemini's behavior or use fetch directly
            let responseMsg = '';
            
            // We use callGemini directly but with a small trick: 
            // the transcript is "Say exactly 'OK'" and prompt is empty
            // To ensure it works with the prompt injection, we'll just do a custom fetch here
            // to avoid messing with the complex prompt logic in callGemini

            let API_URL = '';
            let payload = {};
            let headers = {
                'Content-Type': 'application/json'
            };

            const testPrompt = "Please reply with exactly 'Connection OK'. Do not say anything else.";

            if (provider === 'gemini') {
                API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
                payload = { contents: [{ parts: [{ text: testPrompt }] }] };
            } else if (provider === 'anthropic') {
                API_URL = 'https://api.anthropic.com/v1/messages';
                payload = { model: model, max_tokens: 20, messages: [{ role: 'user', content: testPrompt }] };
                headers['x-api-key'] = key;
                headers['anthropic-version'] = '2023-06-01';
                headers['anthropic-dangerous-direct-browser-access'] = 'true';
            } else {
                const endpoints = {
                    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
                    groq: 'https://api.groq.com/openai/v1/chat/completions',
                    openai: 'https://api.openai.com/v1/chat/completions',
                };
                API_URL = endpoints[provider];
                payload = { model: model, messages: [{ role: 'user', content: testPrompt }] };
                headers['Authorization'] = `Bearer ${key}`;
                if (provider === 'openrouter') {
                    headers['HTTP-Referer'] = 'chrome-extension://subtitle-ai-summarizer';
                    headers['X-Title'] = 'Subtitle AI Summarizer';
                }
            }

            const response = await fetch(API_URL, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                const errData = await response.json();
                throw new Error(parseApiError(errData, `${provider} connection failed`));
            }

            testResult.textContent = '✅ Connection successful!';
            testResult.style.color = '#10b981';
            testResult.style.background = 'rgba(16, 185, 129, 0.1)';
        } catch (err) {
            testResult.textContent = '❌ Error: ' + err.message;
            testResult.style.color = '#d03050';
            testResult.style.background = 'rgba(208, 48, 80, 0.1)';
        } finally {
            testBtn.disabled = false;
            testBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4 12 14.01l-3-3"/></svg> Test Connection';
            testResult.classList.remove('hidden');
        }
    }

    function resetView() {
        initialView.classList.remove('hidden');
        loadingView.classList.add('hidden');
        resultView.classList.add('hidden');
        errorView.classList.add('hidden');
        if (resetBtn) resetBtn.classList.add('hidden');
        currentSummaryRaw = '';
        setCopyEnabled(false);
    }

    function showError(msg) {
        stopTimer();
        initialView.classList.add('hidden');
        loadingView.classList.add('hidden');
        resultView.classList.add('hidden');
        errorView.classList.remove('hidden');
        if (errorMsg) errorMsg.textContent = msg;
        currentSummaryRaw = '';
        setCopyEnabled(false);
    }

    function showLoading(text) {
        initialView.classList.add('hidden');
        loadingView.classList.remove('hidden');
        resultView.classList.add('hidden');
        errorView.classList.add('hidden');
        setCopyEnabled(false);
        const loadingTextEl = document.getElementById('loading-text');
        if (loadingTextEl) {
            loadingTextEl.innerHTML = '<span style="width:6px;height:6px;border-radius:50%;background:var(--accent);animation:pulse 1s infinite;"></span> ' + text;
        }
    }

    function setCopyEnabled(enabled) {
        if (!copyBtn) return;
        copyBtn.disabled = !enabled;
        copyBtn.setAttribute('aria-disabled', String(!enabled));
        copyBtn.title = enabled ? 'Copy result to clipboard' : 'No result to copy';
    }

    function setCopyButtonLabel(label) {
        const labelEl = copyBtn?.querySelector('span');
        if (labelEl) {
            labelEl.textContent = label;
        } else if (copyBtn) {
            copyBtn.textContent = label;
        }
    }

    let elapsedInterval = null;
    let startTime = null;

    function startTimer() {
        startTime = Date.now();
        const el = document.getElementById('elapsed-time');
        if (elapsedInterval) clearInterval(elapsedInterval);
        elapsedInterval = setInterval(() => {
            if (el) el.textContent = ((Date.now() - startTime) / 1000).toFixed(1) + 's';
        }, 100);
    }

    function stopTimer() {
        if (elapsedInterval) {
            clearInterval(elapsedInterval);
            elapsedInterval = null;
        }
    }

    function resetSteps() {
        ['step-tab', 'step-scrape', 'step-generate', 'step-render'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.classList.remove('done', 'active');
                const ind = el.querySelector('.indicator');
                if (ind) ind.innerHTML = '';
            }
        });
    }

    function setStep(stepId) {
        const steps = ['step-tab', 'step-scrape', 'step-generate', 'step-render'];
        const idx = steps.indexOf(stepId);
        steps.forEach((id, i) => {
            const el = document.getElementById(id);
            if (!el) return;
            if (i < idx) {
                el.classList.add('done');
                el.classList.remove('active');
                const ind = el.querySelector('.indicator');
                if (ind) ind.innerHTML = '<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
            } else if (i === idx) {
                el.classList.add('active');
                el.classList.remove('done');
                const ind = el.querySelector('.indicator');
                if (ind) ind.innerHTML = '';
            } else {
                el.classList.remove('done', 'active');
                const ind = el.querySelector('.indicator');
                if (ind) ind.innerHTML = '';
            }
        });
    }

    function showResult(text) {
        stopTimer();
        initialView.classList.add('hidden');
        loadingView.classList.add('hidden');
        resultView.classList.remove('hidden');

        if (resetBtn) resetBtn.classList.remove('hidden');

        currentSummaryRaw = text; // Store raw markdown
        setCopyEnabled(Boolean(text));

        // Use markdown parser
        summaryContent.innerHTML = parseMarkdown(text);

        // Add listeners to new copy code buttons
        addCodeCopyListeners();
    }

    function parseMarkdown(text) {
        if (!text) return '';

        // 1. Extract and protect code blocks
        const codeBlocks = [];
        let html = text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/```([\s\S]*?)```/g, (match, code) => {
                const id = `CODEBLOCK_${codeBlocks.length}`;
                codeBlocks.push(`<div class="code-block-container">
                    <button class="copy-code-btn">Copy</button>
                    <pre><code>${code.trim()}</code></pre>
                </div>`);
                return id;
            });

        // 2. Simple Markdown replacements
        html = html
            // Headers
            .replace(/^### (.*$)/gm, '<h3>$1</h3>')
            .replace(/^## (.*$)/gm, '<h2>$1</h2>')
            .replace(/^# (.*$)/gm, '<h1>$1</h1>')
            // Bold
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            // Inline code
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            // Lists
            .replace(/^\s*[\*\-] (.*$)/gm, '<li>$1</li>');

        // 3. Wrap lists in <ul>
        // This is a simple regex that finds consecutive <li> tags
        html = html.replace(/(<li>.*<\/li>(?:\s*<li>.*<\/li>)*)/g, '<ul>$1</ul>');

        // 4. Handle Paragraphs and Line breaks
        html = html
            .split(/\n\n+/)
            .map(p => {
                const trimmed = p.trim();
                if (!trimmed) return '';
                // If it starts with a block tag, don't wrap in <p>
                if (/^<(h\d|ul|ol|li|pre|div)/i.test(trimmed)) return trimmed;
                return `<p>${trimmed.replace(/\n/g, '<br>')}</p>`;
            })
            .join('');

        // 5. Restore code blocks
        codeBlocks.forEach((block, i) => {
            html = html.replace(`CODEBLOCK_${i}`, block);
        });

        // 6. Final cleanup: remove empty paragraphs or multiple br
        html = html
            .replace(/<p><\/p>/g, '')
            .replace(/(<br>\s*)+<\/li>/g, '</li>')
            .replace(/<\/h(\d)>\s*<br>/g, '</h$1>');

        return `<div class="markdown-body">${html}</div>`;
    }

    function addCodeCopyListeners() {
        const buttons = summaryContent.querySelectorAll('.copy-code-btn');
        buttons.forEach(btn => {
            btn.addEventListener('click', () => {
                const code = btn.nextElementSibling.querySelector('code').innerText;
                navigator.clipboard.writeText(code).then(() => {
                    const originalText = btn.textContent;
                    btn.textContent = 'Copied!';
                    btn.classList.add('copied');
                    setTimeout(() => {
                        btn.textContent = originalText;
                        btn.classList.remove('copied');
                    }, 2000);
                });
            });
        });
    }

    async function startSummarization() {
        const key = apiKeyInput.value.trim();
        const model = modelNameInput.value.trim() || 'gemini-1.5-flash';
        const summaryLanguage = normalizeLanguage(summaryLanguageSelect.value);

        if (!key) {
            toggleSettings();
            return;
        }

        resetSteps();
        startTimer();
        setStep('step-tab');
        showLoading(`Accessing ${currentPlatform === 'udemy' ? 'Udemy' : 'YouTube'} tab...`);

        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (!tab || !tab.url) {
                throw new Error('Please open a course or video page.');
            }
            
            const isUdemy = tab.url.includes('udemy.com');
            const isYoutube = tab.url.includes('youtube.com') || tab.url.includes('youtu.be');
            
            if (currentPlatform === 'udemy' && !isUdemy) {
                throw new Error('Please open a Udemy course page.');
            }
            if (currentPlatform === 'youtube' && !isYoutube) {
                throw new Error('Please open a YouTube video page.');
            }

            // MODIFIED: Use auto-open helper
            setStep('step-scrape');
            showLoading('Scraping transcript...');
            const transcript = await getTranscriptWithAutoOpen(tab.id, tab.url);

            if (!transcript) {
                throw new Error(`Could not find transcript. Please ensure the ${currentPlatform === 'udemy' ? 'course' : 'video'} has subtitles and they are accessible.`);
            }

            setStep('step-generate');
            const provider = getProvider();
            showLoading(`Generating via ${provider} / ${model}...`);
            const summary = await callGemini(key, model, transcript, summaryLanguage);

            setStep('step-render');
            showLoading('Rendering result...');
            showResult(summary);
        } catch (err) {
            console.error(err);
            showError(err.message || 'An error occurred.');
        }
    }

    async function fetchSubtitles() {
        showLoading(`Accessing ${currentPlatform === 'udemy' ? 'Udemy' : 'YouTube'} tab...`);

        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (!tab || !tab.url) {
                throw new Error('Please open a course or video page.');
            }

            const isUdemy = tab.url.includes('udemy.com');
            const isYoutube = tab.url.includes('youtube.com') || tab.url.includes('youtu.be');
            
            if (currentPlatform === 'udemy' && !isUdemy) {
                throw new Error('Please open a Udemy course page.');
            }
            if (currentPlatform === 'youtube' && !isYoutube) {
                throw new Error('Please open a YouTube video page.');
            }

            // MODIFIED: Use auto-open helper
            showLoading('Scraping transcript...');
            const transcript = await getTranscriptWithAutoOpen(tab.id, tab.url);

            if (!transcript) {
                throw new Error(`Could not find transcript. Please ensure the ${currentPlatform === 'udemy' ? 'course' : 'video'} has subtitles and they are accessible.`);
            }

            showResult(transcript);

            // Auto copy to clipboard
            await navigator.clipboard.writeText(transcript);
            setCopyButtonLabel('Copied!');
            setTimeout(() => setCopyButtonLabel('Copy'), 2000);
        } catch (err) {
            console.error(err);
            showError(err.message || 'An error occurred.');
        }
    }


    // MODIFIED: Tries to find and click the transcript button
    async function tryOpenTranscript(tabId) {
        try {
            const results = await chrome.scripting.executeScript({
                target: { tabId: tabId },
                func: () => {
                    // Try to find the button
                    let btn = null;

                    // Strategy 1: Search by the specific icon ID the user mentioned
                    const svgUse = document.querySelector('use[href="#icon-transcript"], use[xlink\\:href="#icon-transcript"]');
                    if (svgUse) {
                        btn = svgUse.closest('button');
                    }

                    // Strategy 2: Common data attribs
                    if (!btn) {
                        btn = document.querySelector('button[data-purpose="transcript-toggle"]');
                    }

                    // Strategy 3: Aria labels (Thai and English)
                    if (!btn) {
                        btn = document.querySelector('button[aria-label*="Transcript"], button[aria-label*="ถอดความ"]');
                    }

                    if (btn) {
                        btn.click();
                        return true;
                    }
                    return false;
                }
            });

            if (results && results[0] && results[0].result === true) {
                return true;
            }
        } catch (err) {
            console.error('Failed to toggle transcript:', err);
        }
        return false;
    }

    function buildYouTubeTimedTextUrl(videoId, track) {
        const url = new URL('https://www.youtube.com/api/timedtext');
        url.searchParams.set('v', videoId);
        url.searchParams.set('lang', track.languageCode);
        url.searchParams.set('fmt', 'json3');
        if (track.name) url.searchParams.set('name', track.name);
        if (track.kind) url.searchParams.set('kind', track.kind);
        return url.toString();
    }

    async function getYouTubePlayerContextFromPage(tabId) {
        const results = await chrome.scripting.executeScript({
            target: { tabId: tabId },
            world: 'MAIN',
            func: () => {
                function readYtcfg(key) {
                    try {
                        if (window.ytcfg?.get) return window.ytcfg.get(key);
                    } catch (err) {}
                    return null;
                }

                function extractJsonAfterMarker(text, marker) {
                    const index = text.indexOf(marker);
                    if (index === -1) return null;
                    const start = text.indexOf("{", index + marker.length);
                    if (start === -1) return null;

                    let depth = 0;
                    let inString = false;
                    let escaped = false;
                    for (let i = start; i < text.length; i++) {
                        const char = text[i];
                        if (escaped) {
                            escaped = false;
                            continue;
                        }
                        if (char === "\\") {
                            escaped = true;
                            continue;
                        }
                        if (char === '"') {
                            inString = !inString;
                            continue;
                        }
                        if (inString) continue;
                        if (char === "{") depth++;
                        if (char === "}") depth--;
                        if (depth === 0) {
                            try {
                                return JSON.parse(text.slice(start, i + 1));
                            } catch (err) {
                                return null;
                            }
                        }
                    }
                    return null;
                }

                function findTranscriptParams(value, seen = new Set()) {
                    if (!value || typeof value !== 'object') return null;
                    if (seen.has(value)) return null;
                    seen.add(value);

                    if (value.getTranscriptEndpoint?.params) {
                        return value.getTranscriptEndpoint.params;
                    }

                    if (Array.isArray(value)) {
                        for (const item of value) {
                            const found = findTranscriptParams(item, seen);
                            if (found) return found;
                        }
                        return null;
                    }

                    for (const child of Object.values(value)) {
                        const found = findTranscriptParams(child, seen);
                        if (found) return found;
                    }
                    return null;
                }

                function getInitialDataFromPage() {
                    if (window.ytInitialData) {
                        return window.ytInitialData;
                    }
                    const scripts = Array.from(document.scripts);
                    for (const script of scripts) {
                        const text = script.textContent || "";
                        const parsed = extractJsonAfterMarker(text, "ytInitialData");
                        if (parsed) return parsed;
                    }
                    return null;
                }

                function getPlayerResponseFromPage() {
                    if (window.ytInitialPlayerResponse) {
                        return window.ytInitialPlayerResponse;
                    }
                    const scripts = Array.from(document.scripts);
                    for (const script of scripts) {
                        const text = script.textContent || "";
                        const parsed = extractJsonAfterMarker(text, "ytInitialPlayerResponse");
                        if (parsed) return parsed;
                    }
                    return null;
                }

                const playerResponse = getPlayerResponseFromPage();
                const initialData = getInitialDataFromPage();
                const tracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
                return {
                    tracks,
                    innertubeApiKey: readYtcfg('INNERTUBE_API_KEY'),
                    innertubeContext: readYtcfg('INNERTUBE_CONTEXT'),
                    clientName: readYtcfg('INNERTUBE_CLIENT_NAME') || 'WEB',
                    clientVersion: readYtcfg('INNERTUBE_CLIENT_VERSION') || '2.20240101.00.00',
                    visitorData: readYtcfg('VISITOR_DATA') || '',
                    transcriptParams: findTranscriptParams(initialData)
                };
            }
        });

        return results?.[0]?.result || { tracks: [] };
    }

    async function getYouTubeTracksFromTimedTextList(videoUrl) {
        const videoId = getYouTubeVideoId(videoUrl);
        if (!videoId) return [];

        const listUrl = new URL('https://www.youtube.com/api/timedtext');
        listUrl.searchParams.set('type', 'list');
        listUrl.searchParams.set('v', videoId);

        const response = await fetch(listUrl.toString());
        if (!response.ok) return [];

        const xmlText = await response.text();
        return parseYouTubeTimedTextTrackList(xmlText).map(track => ({
            ...track,
            baseUrl: buildYouTubeTimedTextUrl(videoId, track)
        }));
    }

    async function getYouTubeTracksFromInnertube(videoUrl, pageContext) {
        const videoId = getYouTubeVideoId(videoUrl);
        const apiKey = pageContext?.innertubeApiKey;
        if (!videoId || !apiKey) return [];

        const response = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                videoId,
                context: {
                    client: {
                        clientName: pageContext.clientName || 'WEB',
                        clientVersion: pageContext.clientVersion || '2.20240101.00.00',
                        visitorData: pageContext.visitorData || undefined
                    }
                }
            })
        });

        if (!response.ok) return [];
        const responseText = await response.text();
        if (!responseText.trim()) return [];
        try {
            const data = JSON.parse(responseText);
            return data?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        } catch (err) {
            return [];
        }
    }

    async function fetchCaptionTextFromTab(tabId, captionUrl) {
        const results = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            func: async (url) => {
                try {
                    const response = await fetch(url, {
                        credentials: 'include',
                        cache: 'no-store'
                    });
                    return response.ok ? await response.text() : '';
                } catch (err) {
                    return '';
                }
            },
            args: [captionUrl]
        });

        return results?.[0]?.result || '';
    }

    async function fetchTranscriptPanelFromTab(tabId, pageContext) {
        if (!pageContext?.innertubeApiKey || !pageContext?.transcriptParams) {
            return '';
        }

        const context = pageContext.innertubeContext || {
            client: {
                clientName: pageContext.clientName || 'WEB',
                clientVersion: pageContext.clientVersion || '2.20240101.00.00',
                visitorData: pageContext.visitorData || undefined
            }
        };

        const results = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            func: async ({ apiKey, context, params }) => {
                try {
                    const response = await fetch(`https://www.youtube.com/youtubei/v1/get_transcript?key=${encodeURIComponent(apiKey)}`, {
                        method: 'POST',
                        credentials: 'include',
                        cache: 'no-store',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-Goog-Visitor-Id': context?.client?.visitorData || '',
                            'X-Youtube-Client-Name': '1',
                            'X-Youtube-Client-Version': context?.client?.clientVersion || ''
                        },
                        body: JSON.stringify({ context, params })
                    });
                    return response.ok ? await response.text() : '';
                } catch (err) {
                    return '';
                }
            },
            args: [{
                apiKey: pageContext.innertubeApiKey,
                context,
                params: pageContext.transcriptParams
            }]
        });

        return results?.[0]?.result || '';
    }

    async function getTranscriptFromPanelEndpoint(tabId, pageContext) {
        const transcriptPanelText = await fetchTranscriptPanelFromTab(tabId, pageContext);
        if (!transcriptPanelText) return '';
        try {
            return parseYouTubeTranscriptRenderer(JSON.parse(transcriptPanelText));
        } catch (err) {
            return '';
        }
    }

    async function fetchYouTubeTranscriptFromService(videoUrl, language = 'en', attempts = 3) {
        const languages = [language || 'en', 'en', 'th'].filter((item, index, arr) => item && arr.indexOf(item) === index);
        let lastStatus = 'none';

        for (const selectedLanguage of languages) {
            const serviceUrl = buildYouTubeTranscriptServiceUrl(videoUrl, selectedLanguage);
            for (let attempt = 1; attempt <= attempts; attempt++) {
                try {
                    const response = await fetch(serviceUrl, {
                        headers: {
                            'Accept': 'application/json,text/plain,*/*'
                        }
                    });
                    lastStatus = `${response.status}`;
                    if (!response.ok) {
                        await new Promise(resolve => setTimeout(resolve, 600 * attempt));
                        continue;
                    }

                    const data = await response.json();
                    const transcript = parseYouTubeTranscriptServiceResponse(data);
                    if (transcript) {
                        return { transcript, status: lastStatus, language: data?.resolvedLanguage || selectedLanguage };
                    }
                } catch (err) {
                    lastStatus = err.message || 'error';
                    await new Promise(resolve => setTimeout(resolve, 600 * attempt));
                }
            }
        }

        return { transcript: '', status: lastStatus, language: '' };
    }

    async function getYouTubeTranscript(tabId, videoUrl) {
        const debug = {
            videoId: getYouTubeVideoId(videoUrl) || 'unknown',
            pageTracks: 0,
            listTracks: 0,
            innertubeTracks: 0,
            fetchStatus: '',
            transcriptEndpoint: '',
            serviceStatus: ''
        };

        try {
            const pageContext = await getYouTubePlayerContextFromPage(tabId);
            let tracks = pageContext.tracks || [];
            debug.pageTracks = tracks.length;

            if (tracks.length === 0) {
                tracks = await getYouTubeTracksFromTimedTextList(videoUrl);
                debug.listTracks = tracks.length;
            }
            if (tracks.length === 0) {
                tracks = await getYouTubeTracksFromInnertube(videoUrl, pageContext);
                debug.innertubeTracks = tracks.length;
            }

            const selectedTrack = selectYouTubeCaptionTrack(tracks);
            if (!selectedTrack?.baseUrl) {
                const transcriptFromPanel = await getTranscriptFromPanelEndpoint(tabId, pageContext);
                debug.transcriptEndpoint = transcriptFromPanel ? 'ok' : 'empty';
                if (transcriptFromPanel) {
                    return transcriptFromPanel;
                }

                const serviceResult = await fetchYouTubeTranscriptFromService(videoUrl, 'en');
                debug.serviceStatus = serviceResult.status;
                if (serviceResult.transcript) {
                    return serviceResult.transcript;
                }

                throw new Error(`No caption track found (videoId=${debug.videoId}, page=${debug.pageTracks}, timedtext=${debug.listTracks}, innertube=${debug.innertubeTracks}, transcriptEndpoint=${debug.transcriptEndpoint}, service=${debug.serviceStatus}).`);
            }

            const result = await findFirstYouTubeTranscript(tracks, [
                async (captionUrl) => {
                    const response = await fetch(captionUrl);
                    debug.fetchStatus = `extension:${response.status}`;
                    return response.ok ? response.text() : '';
                },
                async (captionUrl) => {
                    const text = await fetchCaptionTextFromTab(tabId, captionUrl);
                    debug.fetchStatus = text ? 'tab:200' : `${debug.fetchStatus},tab:empty`;
                    return text;
                }
            ]);

            if (result.transcript) {
                return result.transcript;
            }

            const transcriptFromPanel = await getTranscriptFromPanelEndpoint(tabId, pageContext);
            debug.transcriptEndpoint = transcriptFromPanel ? 'ok' : 'empty';
            if (transcriptFromPanel) {
                return transcriptFromPanel;
            }

            const serviceResult = await fetchYouTubeTranscriptFromService(videoUrl, selectedTrack.languageCode || 'en');
            debug.serviceStatus = serviceResult.status;
            if (serviceResult.transcript) {
                return serviceResult.transcript;
            }

            throw new Error(`Caption response was empty (videoId=${debug.videoId}, selectedTrack=${selectedTrack.languageCode || 'unknown'}, triedTracks=${tracks.length}, sourceStatus=${debug.fetchStatus || 'none'}, transcriptEndpoint=${debug.transcriptEndpoint}, service=${debug.serviceStatus}).`);

        } catch (err) {
            console.error('Failed to get YouTube transcript:', err);
            throw err;
        }
    }

    function getTranscriptFromDOM(tabId) {
        return new Promise((resolve, reject) => {
            chrome.scripting.executeScript({
                target: { tabId: tabId },
                func: () => {
                    // Select all elements with data-purpose="cue-text"
                    const cues = document.querySelectorAll('[data-purpose="cue-text"]');
                    if (!cues || cues.length === 0) {
                        return null;
                    }
                    // specific to the HTML structure user provided, text is inside the span
                    return Array.from(cues)
                        .map(el => el.innerText.trim())
                        .filter(text => text.length > 0)
                        .join(' ');
                }
            }, (results) => {
                if (chrome.runtime.lastError) {
                    reject(chrome.runtime.lastError);
                } else if (results && results[0]) {
                    resolve(results[0].result);
                } else {
                    resolve(null);
                }
            });
        });
    }

    async function getTranscriptWithAutoOpen(tabId, tabUrl) {
        const platform = currentPlatform;
        
        // First try
        let transcript = platform === 'udemy' 
            ? await getTranscriptFromDOM(tabId) 
            : await getYouTubeTranscript(tabId, tabUrl);

        if (transcript) {
            return transcript;
        }

        // If not found, try to click the button (only for Udemy, YouTube uses API approach)
        if (platform === 'udemy') {
            showLoading('Attempting to open Transcript panel...');
            const opened = await tryOpenTranscript(tabId);

            if (opened) {
                // specific delay to allow UI to settle
                await new Promise(resolve => setTimeout(resolve, 2000));
                // Second try
                transcript = await getTranscriptFromDOM(tabId);
            }
        } else {
            // For YouTube, if the API approach failed, it's likely no captions exist
            showLoading('YouTube captions not found...');
            await new Promise(resolve => setTimeout(resolve, 1000));
        }

        return transcript;
    }

    async function callGemini(apiKey, model, text, language) {

        // Load config from json file
        let config = {};
        try {
            const response = await fetch(chrome.runtime.getURL('config.json'));
            if (response.ok) {
                config = await response.json();
            }
        } catch (e) {
            console.warn('Failed to load config.json, using defaults', e);
        }

        let customSystemPrompt = null;
        try {
            const promptResponse = await fetch(chrome.runtime.getURL('systemprompt.txt'));
            if (promptResponse.ok) {
                customSystemPrompt = await promptResponse.text();
            }
        } catch (e) {
            console.warn('Failed to load systemprompt.txt', e);
        }

        // Truncate if too long (approx char count logic)
        const maxLength = 100000;
        if (text.length > maxLength) {
            text = text.substring(0, maxLength) + '... (truncated)';
        }

        const systemPrompt = customSystemPrompt || config.systemPrompt || "สรุปเนื้อหาสำคัญจากคำบรรยายนี้ให้เป็นภาษาไทยที่เข้าใจง่าย:\n" +
            "1. สรุปใจความสำคัญหลัก (Key Idea) ใน 1-2 ประโยค\n" +
            "2. อธิบายประเด็นสำคัญเป็นข้อๆ (Bullet points) 3-5 ข้อ\n" +
            "3. คำศัพท์เทคนิคที่ควรรู้ (ถ้ามี) พร้อมคำแปลและความหมายสั้นๆ\n" +
            "4. ใช้ภาษาที่เป็นกันเองและใช้ Emoji ประกอบให้น่าอ่าน";

        const finalTextContent = buildSummaryPrompt(systemPrompt, text, language);

        const provider = getProvider();

        if (provider === 'gemini') {
            // ── Gemini native API ──
            const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
            const payload = {
                contents: [{ parts: [{ text: finalTextContent }] }]
            };
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (!response.ok) {
                const errData = await response.json();
                throw new Error(parseApiError(errData, 'Gemini API Error'));
            }
            const data = await response.json();
            return data.candidates[0].content.parts[0].text;

        } else if (provider === 'anthropic') {
            // ── Anthropic Messages API ──
            const API_URL = 'https://api.anthropic.com/v1/messages';
            const payload = {
                model: model,
                max_tokens: 4096,
                messages: [
                    { role: 'user', content: finalTextContent }
                ]
            };
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                    'anthropic-dangerous-direct-browser-access': 'true',
                },
                body: JSON.stringify(payload)
            });
            if (!response.ok) {
                const errData = await response.json();
                throw new Error(parseApiError(errData, 'Anthropic API Error'));
            }
            const data = await response.json();
            return data.content[0].text;

        } else {
            // ── OpenAI-compatible API (OpenRouter / Groq / OpenAI) ──
            const endpoints = {
                openrouter: 'https://openrouter.ai/api/v1/chat/completions',
                groq: 'https://api.groq.com/openai/v1/chat/completions',
                openai: 'https://api.openai.com/v1/chat/completions',
            };
            const API_URL = endpoints[provider];
            const payload = {
                model: model,
                messages: [
                    { role: 'user', content: finalTextContent }
                ]
            };
            const headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            };
            if (provider === 'openrouter') {
                headers['HTTP-Referer'] = 'chrome-extension://subtitle-ai-summarizer';
                headers['X-Title'] = 'Subtitle AI Summarizer';
            }
            const response = await fetch(API_URL, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload)
            });
            if (!response.ok) {
                const errData = await response.json();
                throw new Error(parseApiError(errData, `${provider} API Error`));
            }
            const data = await response.json();
            return data.choices[0].message.content;
        }
    }

    function copyToClipboard() {
        const textToCopy = currentSummaryRaw || summaryContent.innerText;
        if (!textToCopy.trim()) {
            setCopyEnabled(false);
            return;
        }
        navigator.clipboard.writeText(textToCopy).then(() => {
            setCopyButtonLabel('Copied!');
            setTimeout(() => setCopyButtonLabel('Copy'), 2000);
        });
    }

    function exportMarkdown() {
        const markdown = currentSummaryRaw || summaryContent.innerText;
        if (!markdown) {
            return;
        }

        const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = createMarkdownFilename(new Date(), currentPlatform);
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);

        const originalText = exportMdBtn.textContent;
        exportMdBtn.textContent = 'Exported!';
        setTimeout(() => exportMdBtn.textContent = originalText, 2000);
    }

    function openFullPage() {
        const content = summaryContent.innerHTML;
        const fullHtml = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>AI Summary - Full View</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&display=swap" rel="stylesheet">
    <style>
        body {
            background-color: #333;
            color: #f8fafc;
            font-family: 'Inter', sans-serif;
            padding: 40px;
            display: flex;
            justify-content: center;
            line-height: 1.6;
            margin: 0;
        }
        .container {
            max-width: 900px;
            width: 100%;
            background-color: #1e293b;
            padding: 40px;
            border-radius: 12px;
            box-shadow: 0 10px 25px rgba(0,0,0,0.5);
            border: 1px solid #334155;
        }
        /* Markdown Styling - Reused from sidepanel.css */
        .markdown-body h1, .markdown-body h2, .markdown-body h3 {
            margin-top: 24px;
            margin-bottom: 12px;
            color: #fff;
        }
        .markdown-body h1 { border-bottom: 2px solid #334155; padding-bottom: 10px; font-size: 2em; }
        .markdown-body p { margin-bottom: 16px; font-size: 1.1em; }
        .markdown-body ul { margin-bottom: 16px; padding-left: 25px; }
        .markdown-body li { margin-bottom: 6px; }
        .markdown-body code {
            background-color: rgba(255, 255, 255, 0.1);
            padding: 3px 6px;
            border-radius: 4px;
            font-family: monospace;
        }
        .markdown-body pre {
            background-color: #0f172a;
            padding: 20px;
            border-radius: 8px;
            overflow-x: auto;
            border: 1px solid #334155;
            position: relative;
        }
        .code-block-container { position: relative; }
        .copy-code-btn {
            position: absolute;
            top: 10px;
            right: 10px;
            background: rgba(255, 255, 255, 0.1);
            border: 1px solid rgba(255, 255, 255, 0.2);
            color: #94a3b8;
            padding: 5px 12px;
            border-radius: 4px;
            cursor: pointer;
        }
        @media print {
            body { background: white; color: black; padding: 0; }
            .container { box-shadow: none; border: none; max-width: 100%; }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="markdown-body">
            ${content}
        </div>
    </div>
    <script>
        // Re-add copy listeners for the new page
        document.querySelectorAll('.copy-code-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const code = btn.nextElementSibling.innerText;
                navigator.clipboard.writeText(code).then(() => {
                    const original = btn.textContent;
                    btn.textContent = 'Copied!';
                    setTimeout(() => btn.textContent = original, 2000);
                });
            });
        });
    </script>
</body>
</html>`;

        const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
    }
});

// --- Shopee Port: Batch Logic ---


