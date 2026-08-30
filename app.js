let fileCatalog = [];
let activeFileId = localStorage.getItem('active_file_id') || 'all';
let vocabData = [];

let userProgress = JSON.parse(localStorage.getItem('vocab_app_progress')) || {
    stats: { totalAnswered: 0, correctCount: 0 },
    cardState: {},
    wrongList: []
};

let currentFcIndex = 0;
let currentQuizItem = null;
let currentSpellingItem = null;

// HỆ THỐNG GIAI ĐOẠN ĐỘNG (ADAPTIVE STAGES)
let spellingConfig = {
    stageSizes: [5, 7, 10, 12, 15, 20],
    currentStageIndex: 0,
    stagesList: [],          
    currentQueue: [],        
    wrongQueue: [],          
    currentIndex: 0,
    isReviewingMistakes: false,
    retryCurrentWord: false,
    onModalCloseCallback: null
};

document.addEventListener("DOMContentLoaded", async () => {
    await loadFileIndex();
    await loadFileData(activeFileId);
    
    // Lắng nghe phím Enter toàn cục khi Modal đang mở
    window.addEventListener('keydown', (e) => {
        const modal = document.getElementById('custom-modal');
        if (modal && modal.classList.contains('active') && e.key === 'Enter') {
            e.preventDefault();
            closeCustomModal();
        }
    });
});

async function loadFileIndex() {
    try {
        const res = await fetch('data/file_index.json');
        fileCatalog = await res.json();
        
        const selector = document.getElementById('file-selector');
        selector.innerHTML = '';
        fileCatalog.forEach(item => {
            const opt = document.createElement('option');
            opt.value = item.id;
            opt.innerText = item.title;
            if(item.id === activeFileId) opt.selected = true;
            selector.appendChild(opt);
        });
    } catch (err) {
        console.error("Lỗi tải index:", err);
    }
}

async function loadFileData(fileId) {
    activeFileId = fileId;
    localStorage.setItem('active_file_id', fileId);

    if (fileId === 'all') {
        vocabData = [];
        for (const item of fileCatalog) {
            if (item.id === 'all') continue;
            const customList = localStorage.getItem(`vocab_custom_${item.id}`);
            if (customList) {
                vocabData = vocabData.concat(JSON.parse(customList));
            } else {
                try {
                    const res = await fetch(item.file);
                    const data = await res.json();
                    vocabData = vocabData.concat(data);
                } catch (err) {
                    console.error(`Lỗi nạp file ${item.file}:`, err);
                }
            }
        }
    } else {
        const customList = localStorage.getItem(`vocab_custom_${fileId}`);
        if (customList) {
            vocabData = JSON.parse(customList);
        } else {
            const fileObj = fileCatalog.find(f => f.id === fileId) || fileCatalog[0];
            try {
                const res = await fetch(fileObj.file);
                vocabData = await res.json();
            } catch (err) {
                console.error("Lỗi nạp JSON:", err);
                vocabData = [];
            }
        }
    }

    vocabData = shuffleArray(vocabData);

    currentFcIndex = 0;
    updateDashboardStats();
    initFlashcard();
    initQuiz();
    initSpellingSystem();
    updateMistakesBadge();
}

async function changeActiveFile(fileId) {
    await loadFileData(fileId);
}

function switchView(viewName) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    
    const targetView = document.getElementById(`view-${viewName}`);
    if(targetView) targetView.classList.add('active');

    if(viewName === 'dashboard') updateDashboardStats();
    if(viewName === 'mistakes') renderMistakesView();
    if(viewName === 'spelling') {
        setTimeout(() => {
            const input = document.getElementById('spelling-input');
            if(input) input.focus();
        }, 100);
    }
}

function toggleTheme() {
    const isDark = document.body.getAttribute('data-theme') === 'dark';
    document.body.setAttribute('data-theme', isDark ? 'light' : 'dark');
    document.getElementById('theme-icon').innerText = isDark ? '🌙' : '☀️';
}

function speakCurrentWord(text = null) {
    if (!vocabData.length) return;
    const wordToSpeak = text || vocabData[currentFcIndex].word;
    const utterance = new SpeechSynthesisUtterance(wordToSpeak);
    utterance.lang = 'en-US';
    window.speechSynthesis.speak(utterance);
}

function speakSpellingWord() {
    if (currentSpellingItem) {
        speakCurrentWord(currentSpellingItem.word);
    }
}

// Custom Modal System (Hỗ trợ nút bấm + Enter)
function showCustomModal(title, message, icon = "🎉", onClose = null) {
    document.getElementById('modal-icon').innerText = icon;
    document.getElementById('modal-title').innerText = title;
    document.getElementById('modal-message').innerText = message;
    
    spellingConfig.onModalCloseCallback = onClose;
    const modal = document.getElementById('custom-modal');
    modal.classList.add('active');
    
    // Tự động focus nút Đồng ý để bấm Enter/Space ăn ngay
    setTimeout(() => {
        const btn = document.getElementById('modal-confirm-btn');
        if (btn) btn.focus();
    }, 50);
}

function closeCustomModal() {
    document.getElementById('custom-modal').classList.remove('active');
    if (spellingConfig.onModalCloseCallback) {
        const callback = spellingConfig.onModalCloseCallback;
        spellingConfig.onModalCloseCallback = null;
        callback();
    }
}

// Flashcard
function initFlashcard() {
    if(!vocabData.length) {
        document.getElementById('fc-front').innerText = "Không có dữ liệu";
        return;
    }
    const item = vocabData[currentFcIndex];
    document.getElementById('fc-topic').innerText = item.topic;
    document.getElementById('fc-front').innerText = item.word;
    document.getElementById('fc-back').innerText = item.meaning;
    document.getElementById('fc-hint').innerText = item.hint ? `Gợi ý: ${item.hint}` : '';
    document.getElementById('flashcard-progress').innerText = `Thẻ ${currentFcIndex + 1} / ${vocabData.length}`;
    document.getElementById('active-flashcard').classList.remove('flipped');
}

function flipCard() {
    document.getElementById('active-flashcard').classList.toggle('flipped');
}

function nextCard() {
    if (!vocabData.length) return;
    currentFcIndex = (currentFcIndex + 1) % vocabData.length;
    initFlashcard();
}

function prevCard() {
    if (!vocabData.length) return;
    currentFcIndex = (currentFcIndex - 1 + vocabData.length) % vocabData.length;
    initFlashcard();
}

function rateFlashcard(rating) {
    if(!vocabData.length) return;
    const currentId = vocabData[currentFcIndex].id;
    if(!userProgress.cardState[currentId]) userProgress.cardState[currentId] = { level: 0, wrongStreak: 0 };
    
    if(rating <= 2) {
        userProgress.cardState[currentId].wrongStreak++;
        if(!userProgress.wrongList.includes(currentId)) userProgress.wrongList.push(currentId);
    } else {
        userProgress.cardState[currentId].level++;
        userProgress.cardState[currentId].wrongStreak = 0;
    }
    
    saveUserData();
    nextCard();
}

// Quiz
function initQuiz(customList = null) {
    const pool = customList || vocabData;
    if(!pool.length) return;
    
    const randomIndex = Math.floor(Math.random() * pool.length);
    currentQuizItem = pool[randomIndex];
    
    document.getElementById('quiz-topic-badge').innerText = currentQuizItem.topic;
    document.getElementById('quiz-question').innerText = `Nghĩa của từ "${currentQuizItem.word}" là gì?`;
    
    let options = [currentQuizItem.meaning];
    while(options.length < Math.min(4, vocabData.length)) {
        let randMeaning = vocabData[Math.floor(Math.random() * vocabData.length)].meaning;
        if(!options.includes(randMeaning)) options.push(randMeaning);
    }
    options.sort(() => Math.random() - 0.5);

    const optsContainer = document.getElementById('quiz-options');
    optsContainer.innerHTML = '';
    document.getElementById('quiz-explanation').style.display = 'none';
    document.getElementById('quiz-next-btn').style.display = 'none';

    options.forEach((opt, idx) => {
        const letter = String.fromCharCode(65 + idx);
        const btn = document.createElement('button');
        btn.className = 'option-btn';
        btn.innerHTML = `<span class="opt-badge">${letter}</span> ${opt}`;
        btn.onclick = () => checkQuizAnswer(btn, opt);
        optsContainer.appendChild(btn);
    });
}

function checkQuizAnswer(selectedBtn, selectedOption) {
    const allBtns = document.querySelectorAll('.option-btn');
    allBtns.forEach(b => b.disabled = true);
    userProgress.stats.totalAnswered++;

    if(selectedOption === currentQuizItem.meaning) {
        selectedBtn.classList.add('correct');
        userProgress.stats.correctCount++;
    } else {
        selectedBtn.classList.add('wrong');
        allBtns.forEach(b => {
            if(b.innerText.includes(currentQuizItem.meaning)) b.classList.add('correct');
        });
        if(!userProgress.wrongList.includes(currentQuizItem.id)) userProgress.wrongList.push(currentQuizItem.id);
    }

    document.getElementById('quiz-exp-text').innerText = `"${currentQuizItem.word}" nghĩa là "${currentQuizItem.meaning}".`;
    document.getElementById('quiz-explanation').style.display = 'block';
    document.getElementById('quiz-next-btn').style.display = 'block';
    saveUserData();
}

function nextQuizQuestion() { initQuiz(); }

// =======================================================
// SPELLING SYSTEM - ADAPTIVE STAGES & RETRY LOGIC
// =======================================================

function shuffleArray(array) {
    let arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function initSpellingSystem() {
    if (!vocabData || !vocabData.length) return;

    let totalWords = [...vocabData];
    spellingConfig.stagesList = [];
    let sizeIdx = 0;

    while (totalWords.length > 0) {
        let chunkSize = spellingConfig.stageSizes[sizeIdx] || 20;
        let chunk = totalWords.splice(0, chunkSize);
        spellingConfig.stagesList.push(chunk);
        if (sizeIdx < spellingConfig.stageSizes.length - 1) sizeIdx++;
    }

    spellingConfig.currentStageIndex = 0;
    startStage(0);
}

function startStage(stageIdx) {
    spellingConfig.currentStageIndex = stageIdx;
    spellingConfig.currentQueue = [...spellingConfig.stagesList[stageIdx]];
    spellingConfig.wrongQueue = [];
    spellingConfig.currentIndex = 0;
    spellingConfig.isReviewingMistakes = false;
    spellingConfig.retryCurrentWord = false;

    renderSpellingWord();
}

function renderSpellingWord() {
    let queue = spellingConfig.currentQueue;
    if (!queue.length) return;

    currentSpellingItem = queue[spellingConfig.currentIndex];

    let stageNum = spellingConfig.currentStageIndex + 1;
    let totalStages = spellingConfig.stagesList.length;
    let statusText = spellingConfig.isReviewingMistakes ? " 🔄 (Sửa câu sai)" : "";
    
    document.getElementById('spelling-stage-info').innerText = `Giai đoạn ${stageNum} / ${totalStages}${statusText}`;
    document.getElementById('spelling-stage-progress').innerText = `Từ ${spellingConfig.currentIndex + 1} / ${queue.length}`;
    document.getElementById('spelling-wrong-count').innerText = `Sai: ${spellingConfig.wrongQueue.length}`;

    document.getElementById('spelling-topic').innerText = currentSpellingItem.topic;
    document.getElementById('spelling-prompt').innerText = currentSpellingItem.meaning;

    const inputEl = document.getElementById('spelling-input');
    if (inputEl) {
        inputEl.value = '';
        inputEl.focus();
    }
    document.getElementById('spelling-feedback').innerText = '';
}

function checkSpelling() {
    if (!currentSpellingItem) return;

    const inputEl = document.getElementById('spelling-input');
    const input = inputEl.value.trim().toLowerCase();
    const target = currentSpellingItem.word.toLowerCase();
    const fb = document.getElementById('spelling-feedback');

    if (input === target) {
        fb.style.color = "var(--success)";
        
        if (spellingConfig.retryCurrentWord) {
            fb.innerText = "✨ Đã sửa đúng! Chuyển tiếp...";
            spellingConfig.retryCurrentWord = false;
        } else {
            fb.innerText = "✨ Hoàn toàn chính xác!";
        }

        setTimeout(() => {
            spellingConfig.currentIndex++;
            let queue = spellingConfig.currentQueue;

            if (spellingConfig.currentIndex >= queue.length) {
                if (spellingConfig.wrongQueue.length > 0) {
                    showCustomModal(
                        "Cần ôn lại câu sai", 
                        `Bạn đã hoàn thành lượt 1 nhưng có ${spellingConfig.wrongQueue.length} từ bị gõ sai. Hãy gõ lại chính xác các từ này!`, 
                        "⚠️",
                        () => {
                            spellingConfig.currentQueue = shuffleArray([...spellingConfig.wrongQueue]);
                            spellingConfig.wrongQueue = [];
                            spellingConfig.currentIndex = 0;
                            spellingConfig.isReviewingMistakes = true;
                            renderSpellingWord();
                        }
                    );
                } else {
                    if (spellingConfig.currentStageIndex < spellingConfig.stagesList.length - 1) {
                        showCustomModal(
                            "Xuất Sắc!", 
                            `Bạn đã vượt qua Giai đoạn ${spellingConfig.currentStageIndex + 1}! Chuẩn bị bước sang Giai đoạn ${spellingConfig.currentStageIndex + 2}.`, 
                            "🎉",
                            () => { startStage(spellingConfig.currentStageIndex + 1); }
                        );
                    } else {
                        showCustomModal(
                            "Chúc Mừng!", 
                            "Bạn đã hoàn thành toàn bộ tất cả các giai đoạn trong File từ vựng này!", 
                            "🏆",
                            () => { initSpellingSystem(); }
                        );
                    }
                }
            } else {
                renderSpellingWord();
            }
        }, 1000);

    } else {
        fb.style.color = "var(--danger)";
        fb.innerText = `❌ Sai rồi! Đáp án: "${currentSpellingItem.word}". Gõ lại đúng để đi tiếp!`;

        spellingConfig.retryCurrentWord = true;

        if (!spellingConfig.wrongQueue.some(item => item.id === currentSpellingItem.id)) {
            spellingConfig.wrongQueue.push(currentSpellingItem);
            document.getElementById('spelling-wrong-count').innerText = `Sai: ${spellingConfig.wrongQueue.length}`;
        }

        if (!userProgress.wrongList.includes(currentSpellingItem.id)) {
            userProgress.wrongList.push(currentSpellingItem.id);
            saveUserData();
        }

        setTimeout(() => {
            inputEl.value = '';
            inputEl.focus();
        }, 1500);
    }
}

// Add Vocab
function addNewVocab(e) {
    e.preventDefault();
    const topic = document.getElementById('new-topic').value.trim();
    const word = document.getElementById('new-word').value.trim();
    const meaning = document.getElementById('new-meaning').value.trim();
    const hint = document.getElementById('new-hint').value.trim();

    const newVocab = { id: Date.now(), topic, word, meaning, hint };
    vocabData.push(newVocab);
    
    localStorage.setItem(`vocab_custom_${activeFileId}`, JSON.stringify(vocabData));
    
    alert(`Đã thêm từ vào File hiện tại thành công!`);
    document.getElementById('add-vocab-form').reset();
    updateDashboardStats();
    initFlashcard();
}

// Mistakes View
function renderMistakesView() {
    const container = document.getElementById('mistakes-list');
    container.innerHTML = '';

    const wrongItems = vocabData.filter(v => userProgress.wrongList.includes(v.id));

    if (wrongItems.length === 0) {
        container.innerHTML = '<p style="color: var(--success); text-align:center; padding: 20px;">🎉 File này bạn không có câu nào bị sai!</p>';
        return;
    }

    const actionHeader = document.createElement('div');
    actionHeader.style.cssText = "display: flex; gap: 12px; margin-bottom: 24px;";
    actionHeader.innerHTML = `<button class="btn btn-primary" onclick="startPracticeMistakesQuiz()">🎯 Tái Luyện Trắc Nghiệm (${wrongItems.length})</button>`;
    container.appendChild(actionHeader);

    wrongItems.forEach(item => {
        const row = document.createElement('div');
        row.style.cssText = "display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border);";
        row.innerHTML = `
            <div>
                <strong style="color: var(--primary);">${item.word}</strong>
                <div style="font-size: 0.85rem; color: var(--muted);">${item.meaning}</div>
            </div>
            <button class="btn btn-outline" style="padding: 6px 12px; font-size: 0.8rem;" onclick="removeFromMistakes(${item.id})">Đã thuộc ✓</button>
        `;
        container.appendChild(row);
    });
}

function startPracticeMistakesQuiz() {
    const wrongItems = vocabData.filter(v => userProgress.wrongList.includes(v.id));
    if(!wrongItems.length) return;
    switchView('quiz');
    initQuiz(wrongItems);
}

function removeFromMistakes(id) {
    userProgress.wrongList = userProgress.wrongList.filter(item => item !== id);
    saveUserData();
    renderMistakesView();
}

// Dashboard & Stats
function updateDashboardStats() {
    const total = vocabData.length;
    const review = userProgress.wrongList.filter(id => vocabData.some(v => v.id === id)).length;
    const accuracy = userProgress.stats.totalAnswered > 0 
        ? Math.round((userProgress.stats.correctCount / userProgress.stats.totalAnswered) * 100) : 0;

    document.getElementById('stat-total').innerText = total;
    document.getElementById('stat-review').innerText = review;
    document.getElementById('stat-accuracy').innerText = `${accuracy}%`;

    const topicMap = {};
    vocabData.forEach(v => { topicMap[v.topic] = (topicMap[v.topic] || 0) + 1; });

    const topicContainer = document.getElementById('topic-progress-list');
    topicContainer.innerHTML = '';
    Object.keys(topicMap).forEach(topic => {
        const item = document.createElement('div');
        item.style.margin = "12px 0";
        item.innerHTML = `
            <div style="display:flex; justify-content:space-between; font-size:0.9rem; font-weight:600; margin-bottom:4px;">
                <span>${topic}</span><span>${topicMap[topic]} từ</span>
            </div>
            <div style="height: 6px; background: var(--surface-2); border-radius: 4px; overflow: hidden;">
                <div style="width: 100%; height: 100%; background: var(--primary);"></div>
            </div>
        `;
        topicContainer.appendChild(item);
    });
}

function updateMistakesBadge() {
    document.getElementById('wrong-count-badge').innerText = userProgress.wrongList.length;
}

function saveUserData() {
    localStorage.setItem('vocab_app_progress', JSON.stringify(userProgress));
    updateMistakesBadge();
}

function resetProgress() {
    if(confirm("Xóa tất cả tiến độ học tập?")) {
        localStorage.clear();
        location.reload();
    }
}