// === app.js (道徳クラスメートAI 統合版ロジック) ===

// 状態管理
const state = {
    apiKey: localStorage.getItem('apiKey') || '',
    lessonName: localStorage.getItem('lessonName') || '',
    moralValue: localStorage.getItem('moralValue') || '',
    grade: localStorage.getItem('grade') || '高学年',
    gender: localStorage.getItem('gender') || '男子',
    pitch: parseFloat(localStorage.getItem('pitch')) || 1.0,
    speed: parseFloat(localStorage.getItem('speed')) || 1.0,
    avatarUrl: localStorage.getItem('avatarUrl') || 'neutral_mid.png',
    context: [],
    predictions: { perspective: '', challenge: '' },
    isListening: false,
    isQuestionMode: false,
    selectedAction: null,
    lastPredictionContextLength: 0
};

// 要素の取得
const els = {
    // 設定画面
    setupScreen: document.getElementById('setup-screen'),
    setupAvatarImg: document.getElementById('setup-avatar-img'),
    gradeSelect: document.getElementById('grade-level'),
    genderSelect: document.getElementById('gender'),
    pitchInput: document.getElementById('voice-pitch'),
    speedInput: document.getElementById('voice-speed'),
    pitchVal: document.getElementById('pitch-val'),
    speedVal: document.getElementById('speed-val'),
    testVoiceBtn: document.getElementById('test-voice-btn'),
    startBtn: document.getElementById('start-btn'),
    apiKeyInput: document.getElementById('api-key'),
    lessonNameInput: document.getElementById('lesson-name'),
    moralValueInput: document.getElementById('moral-value'),
    
    // 授業画面
    mainScreen: document.getElementById('main-screen'),
    transcriptBox: document.getElementById('transcript-box'),
    atmosphereText: document.getElementById('atmosphere-text'),
    avatarImg: document.getElementById('avatar-img'),
    avatarRing: document.querySelector('.avatar-ring'),
    statusBadge: document.getElementById('ai-status-badge'),
    actionBtns: document.querySelectorAll('.action-btn'),
    previewBox: document.getElementById('preview-box'),
    playBtn: document.getElementById('play-btn'),
    stopBtn: document.getElementById('stop-btn'),
    toast: document.getElementById('toast'),
    settingsBtn: document.getElementById('settings-btn'),
    questionInput: document.getElementById('question-input'),
    voiceQuestionBtn: document.getElementById('voice-question-btn'),
    sendQuestionBtn: document.getElementById('send-question-btn'),
    voiceFeedback: document.getElementById('voice-feedback')
};

// === 初期UI同期 ===
if (state.apiKey) els.apiKeyInput.value = state.apiKey;
if (state.lessonName) els.lessonNameInput.value = state.lessonName;
if (state.moralValue) els.moralValueInput.value = state.moralValue;
els.gradeSelect.value = state.grade;
els.genderSelect.value = state.gender;
els.pitchInput.value = state.pitch;
els.speedInput.value = state.speed;

// アバタープレビュー更新
function updateAvatarPreview() {
    const genderStr = els.genderSelect.value;
    const grade = els.gradeSelect.value;
    
    let genderKey = 'neutral';
    if (genderStr === '男子') genderKey = 'boy';
    else if (genderStr === '女子') genderKey = 'girl';
    
    let gradeKey = 'elem';
    if (grade === '高学年' || grade === '中学生') {
        gradeKey = 'mid';
    }
    
    state.avatarUrl = `${genderKey}_${gradeKey}.png`;
    els.setupAvatarImg.src = state.avatarUrl;
    els.avatarImg.src = state.avatarUrl;
}

els.gradeSelect.addEventListener('change', updateAvatarPreview);
els.genderSelect.addEventListener('change', updateAvatarPreview);
updateAvatarPreview();

// 音声ラベル更新
function updateVoiceLabels() {
    els.pitchVal.textContent = parseFloat(els.pitchInput.value).toFixed(1);
    els.speedVal.textContent = parseFloat(els.speedInput.value).toFixed(1);
    state.pitch = parseFloat(els.pitchInput.value);
    state.speed = parseFloat(els.speedInput.value);
}

els.pitchInput.addEventListener('input', updateVoiceLabels);
els.speedInput.addEventListener('input', updateVoiceLabels);
updateVoiceLabels();

// === 音声合成 (共通) ===
function speakText(text) {
    if (!('speechSynthesis' in window)) return;
    
    // AI側のアクションならログに追加
    if (els.mainScreen.classList.contains('active')) {
        addTranscriptLine(text, 'ai');
    }
    
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    utterance.pitch = state.pitch;
    utterance.rate = state.speed;

    const voices = window.speechSynthesis.getVoices();
    const jaVoices = voices.filter(v => v.lang.includes('ja'));
    if (jaVoices.length > 0) utterance.voice = jaVoices[0];

    utterance.onstart = () => {
        updateAIStatus('発話中...', true);
        if (els.playBtn) els.playBtn.disabled = true;
        if (els.stopBtn) els.stopBtn.disabled = false;
    };

    utterance.onend = () => {
        resetAIStatus();
        if (els.mainScreen.classList.contains('active')) {
            state.context.push(text);
            schedulePrediction();
        }
    };

    utterance.onerror = () => resetAIStatus();
    window.speechSynthesis.speak(utterance);
}

els.testVoiceBtn.addEventListener('click', () => {
    const text = `こんにちは！私は${els.gradeSelect.value}の道徳のクラスメートです。設定は完了しましたか？`;
    speakText(text);
});

// === 画面遷移とマイク初期化 ===
let recognition = null;
let micStream = null;

async function startLesson() {
    state.apiKey = els.apiKeyInput.value.trim();
    if (!state.apiKey) {
        alert('Gemini APIキーを入力してください。');
        return;
    }

    // 設定の保存
    localStorage.setItem('apiKey', state.apiKey);
    localStorage.setItem('lessonName', els.lessonNameInput.value.trim());
    localStorage.setItem('moralValue', els.moralValueInput.value.trim());
    localStorage.setItem('grade', els.gradeSelect.value);
    localStorage.setItem('gender', els.genderSelect.value);
    localStorage.setItem('pitch', els.pitchInput.value);
    localStorage.setItem('speed', els.speedInput.value);
    localStorage.setItem('avatarUrl', state.avatarUrl);
    
    // 状態の更新
    state.lessonName = els.lessonNameInput.value.trim();
    state.moralValue = els.moralValueInput.value.trim();
    state.grade = els.gradeSelect.value;
    state.gender = els.genderSelect.value;

    try {
        // マイクの初期化（ユーザー操作イベント内で行う必要がある）
        await initMic();
        
        // 画面の切り替え
        els.setupScreen.classList.remove('active');
        els.mainScreen.classList.add('active');
        
        // 音声認識の開始
        if (recognition) {
            state.isListening = true;
            recognition.start();
            showToast('授業を開始しました！音声を認識しています。');
        }
        
        // 初回の予測
        generatePredictions();
        
    } catch (e) {
        console.error("Mic access failed:", e);
        alert('マイクの使用許可が得られませんでした。ブラウザの設定でマイクを許可して、もう一度お試しください。');
    }
}

els.startBtn.addEventListener('click', startLesson);

els.settingsBtn.addEventListener('click', () => {
    state.isListening = false;
    if (recognition) recognition.stop();
    els.mainScreen.classList.remove('active');
    els.setupScreen.classList.add('active');
});

// === 音声認識ロジック (感度向上版) ===
async function initMic() {
    // 子どもの小さな声を拾いやすくするためのストリーム設定
    micStream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
            echoCancellation: true,
            noiseSuppression: false, // 小さい声をノイズ判定させない
            autoGainControl: true   // 小さい声を増幅する
        } 
    });

    if ('webkitSpeechRecognition' in window) {
        recognition = new webkitSpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'ja-JP';

        recognition.onresult = (event) => {
            let finalTranscript = '';
            for (let i = event.resultIndex; i < event.results.length; ++i) {
                if (event.results[i].isFinal) {
                    finalTranscript += event.results[i][0].transcript;
                }
            }

            if (finalTranscript) {
                if (state.isQuestionMode) {
                    state.isQuestionMode = false;
                    els.voiceQuestionBtn.classList.remove('listening');
                    els.voiceFeedback.classList.remove('active');
                    handleStudentQuestion(finalTranscript);
                } else {
                    addTranscriptLine(finalTranscript, 'student');
                    state.context.push(finalTranscript);
                    schedulePrediction();
                }
            }
        };

        recognition.onend = () => {
            if (state.isListening) {
                try { recognition.start(); } catch (e) {}
            }
        };

        recognition.onerror = (event) => {
            console.error("Speech Recognition Error:", event.error);
            if (event.error === 'not-allowed') {
                showToast('マイクの使用が許可されていません');
                state.isListening = false;
            }
        };
    }
}

// === 授業中のイベントリスナー ===
els.actionBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
        els.actionBtns.forEach(b => b.style.opacity = '0.5');
        const target = e.currentTarget;
        target.style.opacity = '1';
        
        state.selectedAction = target.dataset.type;
        
        if (state.predictions[state.selectedAction]) {
            els.previewBox.textContent = state.predictions[state.selectedAction];
            els.previewBox.style.color = '#f8fafc';
            els.playBtn.disabled = false;
        } else {
            els.previewBox.textContent = '思考中です... もう少し会話が進むのをお待ちください。';
            els.previewBox.style.color = '#94a3b8';
            els.playBtn.disabled = true;
        }
    });
});

els.playBtn.addEventListener('click', () => {
    if (!state.selectedAction || !state.predictions[state.selectedAction]) return;
    speakText(state.predictions[state.selectedAction]);
});

els.stopBtn.addEventListener('click', () => {
    window.speechSynthesis.cancel();
    resetAIStatus();
});

els.sendQuestionBtn.addEventListener('click', () => {
    const question = els.questionInput.value.trim();
    if (question) handleStudentQuestion(question);
});

els.questionInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        const question = els.questionInput.value.trim();
        if (question) handleStudentQuestion(question);
    }
});

els.voiceQuestionBtn.addEventListener('click', () => {
    if (!recognition) return;
    if (state.isQuestionMode) {
        state.isQuestionMode = false;
        els.voiceQuestionBtn.classList.remove('listening');
        els.voiceFeedback.classList.remove('active');
    } else {
        state.isQuestionMode = true;
        els.voiceQuestionBtn.classList.add('listening');
        els.voiceFeedback.classList.add('active');
        showToast('AIに話しかけてね');
    }
});

// === AI処理 (Gemini API) ===
async function handleStudentQuestion(question) {
    els.questionInput.value = '';
    addTranscriptLine(`しつもん：${question}`, 'student');
    state.context.push(`児童からの質問: ${question}`);
    
    updateAIStatus('考え中...', true);
    
    const systemPrompt = `
あなたは、小中学校の道徳の授業に参加する「AIクラスメート」です。
現在、クラスの友達（児童）から直接あなたに質問が届きました。

【設定】 教材:${state.lessonName}, 内容項目:${state.moralValue}, 学年:${state.grade}, キャラクター:${state.gender}
【質問内容】 "${question}"

【ルール】
1. 指定された学年・性別に合った、親しみやすいアニメ風キャラクターで答えて。
2. 絶対に「正解」を教えない。一緒に考える姿勢を見せる。
3. 共感から入る。
4. 短く、2〜3文で答える。
5. 最後は問いかけて、議論を戻す。
`;

    try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${state.apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: systemPrompt }] }],
                generationConfig: { temperature: 0.8, maxOutputTokens: 200 }
            })
        });

        if (!response.ok) throw new Error('API request failed');
        const data = await response.json();
        const responseText = data.candidates[0].content.parts[0].text;
        speakText(responseText);
        
    } catch (error) {
        console.error('Question Error:', error);
        updateAIStatus('待機中');
        showToast('ごめんね、うまく考えられなかったよ。');
    }
}

let predictionTimer = null;
function schedulePrediction() {
    if (predictionTimer) clearTimeout(predictionTimer);
    predictionTimer = setTimeout(generatePredictions, 3000);
}

async function generatePredictions() {
    if (state.context.length === state.lastPredictionContextLength && state.context.length > 0) return;
    
    updateAIStatus('思考予測中...', true);
    
    const contextText = state.context.length > 0 
        ? state.context.slice(-5).join('\n') 
        : '（授業が始まったところです）';

    const systemPrompt = `
あなたは、小中学校の道徳の授業に参加する「AIクラスメート」です。
教材:${state.lessonName}, 内容項目:${state.moralValue}, 学年:${state.grade}, キャラクター:${state.gender}

【現在の会話文脈】
${contextText}

以下の2つの発言案を考えて、JSON形式で出力して。
1. perspective: 新しい視点からの発言案
2. challenge: 考えをゆさぶる発言案
3. atmosphere: 現在のクラスの雰囲気を1文で

{
  "perspective": "...",
  "challenge": "...",
  "atmosphere": "..."
}
`;

    try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${state.apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: systemPrompt }] }],
                generationConfig: { temperature: 0.7, responseMimeType: "application/json" }
            })
        });

        if (!response.ok) throw new Error('API request failed');
        const data = await response.json();
        const parsed = JSON.parse(data.candidates[0].content.parts[0].text);
        
        state.predictions = { perspective: parsed.perspective, challenge: parsed.challenge };
        state.lastPredictionContextLength = state.context.length;
        if (parsed.atmosphere) els.atmosphereText.textContent = parsed.atmosphere;

        updateAIStatus('準備完了');
        showToast('AIが新しい考えを準備しました');

        if (state.selectedAction) {
            els.previewBox.textContent = state.predictions[state.selectedAction];
            els.previewBox.style.color = '#f8fafc';
            els.playBtn.disabled = false;
        }

    } catch (error) {
        console.error('Prediction Error:', error);
        updateAIStatus('待機中');
    }
}

// === UI ユーティリティ ===
function addTranscriptLine(text, speaker) {
    const div = document.createElement('div');
    div.className = `transcript-line ${speaker}`;
    div.textContent = text;
    els.transcriptBox.appendChild(div);
    els.transcriptBox.scrollTop = els.transcriptBox.scrollHeight;
    
    // プレースホルダーを消す
    const placeholder = els.transcriptBox.querySelector('.placeholder-text');
    if (placeholder) placeholder.style.display = 'none';
}

function updateAIStatus(status, isActive = false) {
    els.statusBadge.textContent = status;
    if (isActive) {
        els.avatarRing.classList.add('active');
        els.statusBadge.style.backgroundColor = '#ec4899';
    } else {
        els.avatarRing.classList.remove('active');
        els.statusBadge.style.backgroundColor = '#6366f1';
    }
}

function resetAIStatus() {
    updateAIStatus('待機中');
    els.playBtn.disabled = false;
    els.stopBtn.disabled = true;
}

function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    setTimeout(() => els.toast.classList.remove('show'), 3000);
}

if (speechSynthesis.onvoiceschanged !== undefined) {
    speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
}
