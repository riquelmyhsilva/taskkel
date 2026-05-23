// Firebase SDK imports (v9+)
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import {
    getFirestore,
    collection,
    addDoc,
    onSnapshot,
    query,
    orderBy,
    doc,
    deleteDoc,
    updateDoc,
    serverTimestamp,
    getDocs,
    where,
    writeBatch
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

// --- CONFIGURAÇÃO DO FIREBASE ---
// Carrega as configurações dinamicamente a partir do arquivo .env
async function loadEnv() {
    try {
        const response = await fetch('.env');
        if (!response.ok) {
            throw new Error("Não foi possível carregar o arquivo .env");
        }
        const text = await response.text();
        const env = {};

        // Divide o arquivo por linhas e extrai as chaves/valores
        const lines = text.split(/\r?\n/);
        for (let line of lines) {
            line = line.trim();
            if (!line || line.startsWith('#')) continue;

            const index = line.indexOf('=');
            if (index !== -1) {
                const key = line.slice(0, index).trim();
                let value = line.slice(index + 1).trim();

                // Remove aspas simples ou duplas ao redor do valor, se houver
                if ((value.startsWith('"') && value.endsWith('"')) ||
                    (value.startsWith("'") && value.endsWith("'"))) {
                    value = value.slice(1, -1);
                }

                env[key] = value;
            }
        }
        return env;
    } catch (error) {
        console.error("Erro ao carregar configurações do .env:", error);
        return {};
    }
}

const env = await loadEnv();

const firebaseConfig = {
    apiKey: env.API_KEY || "",
    authDomain: env.AUTH_DOMAIN || "",
    projectId: env.PROJECT_ID || "",
    storageBucket: env.STORAGE_BUCKET || "",
    messagingSenderId: env.MESSAGING_SENDER_ID || "",
    appId: env.APP_ID || "",
    measurementId: env.MEASUREMENT_ID || ""
};


// Inicialização
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const tasksCol = collection(db, "tasks");
const notesCol = collection(db, "notes");

// ===========================
//  TABS - NAVEGAÇÃO
// ===========================
const tabBtns = document.querySelectorAll('.tab-btn');
const tabContents = document.querySelectorAll('.tab-content');
const tabIndicator = document.getElementById('tab-indicator');

// Recuperar aba ativa do localStorage
const savedTab = localStorage.getItem('taskkel-active-tab') || 'tasks';
switchTab(savedTab);

tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        switchTab(tab);
    });
});

function switchTab(tab) {
    // Atualizar botões
    tabBtns.forEach(b => b.classList.remove('active'));
    document.querySelector(`[data-tab="${tab}"]`).classList.add('active');

    // Atualizar indicador
    if (tab === 'notes') {
        tabIndicator.classList.add('at-notes');
    } else {
        tabIndicator.classList.remove('at-notes');
    }

    // Atualizar conteúdo
    tabContents.forEach(c => c.classList.remove('active'));
    document.getElementById(`tab-${tab}`).classList.add('active');

    // Salvar estado
    localStorage.setItem('taskkel-active-tab', tab);
}

// ===========================
//  TAREFAS - CRUD
// ===========================

// Seletores DOM - Tarefas
const taskForm = document.getElementById('task-form');
const taskInput = document.getElementById('task-input');
const taskList = document.getElementById('task-list');
const pendingCount = document.getElementById('pending-count');
const clearCompletedBtn = document.getElementById('clear-completed');
const loader = document.getElementById('loader');

// Adicionar tarefa
taskForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = taskInput.value.trim();

    if (title && firebaseConfig.projectId) {
        try {
            taskInput.value = '';
            await addDoc(tasksCol, {
                title,
                completed: false,
                createdAt: serverTimestamp()
            });
        } catch (error) {
            console.error("Erro ao adicionar:", error);
            alert("Erro ao salvar no Firestore. Verifique suas credenciais.");
        }
    } else if (!firebaseConfig.projectId) {
        alert("Por favor, configure suas credenciais do Firebase no topo do arquivo app.js");
    }
});

// Listar tarefas em tempo real
const tasksQuery = query(tasksCol, orderBy("createdAt", "desc"));

onSnapshot(tasksQuery, (snapshot) => {
    taskList.innerHTML = '';
    let pending = 0;

    if (snapshot.empty) {
        taskList.innerHTML = `<div class="loader"><p>Nenhuma tarefa encontrada.</p></div>`;
        pendingCount.textContent = '0 pendentes';
        return;
    }

    snapshot.forEach((taskDoc) => {
        const task = taskDoc.data();
        const id = taskDoc.id;

        if (!task.completed) pending++;

        const li = document.createElement('li');
        li.className = `task-item ${task.completed ? 'completed' : ''}`;
        li.innerHTML = `
            <div class="checkbox" data-id="${id}" data-status="${task.completed}">
                <i class="fas fa-check"></i>
            </div>
            <span class="task-text">${escapeHtml(task.title)}</span>
            <button class="delete-btn" data-id="${id}">
                <i class="fas fa-trash-can"></i>
            </button>
        `;

        // Event listeners para interatividade
        const checkbox = li.querySelector('.checkbox');
        const text = li.querySelector('.task-text');
        const deleteBtn = li.querySelector('.delete-btn');

        checkbox.onclick = () => toggleStatus(id, task.completed);
        text.onclick = () => toggleStatus(id, task.completed);
        deleteBtn.onclick = () => deleteTask(id);

        taskList.appendChild(li);
    });

    pendingCount.textContent = `${pending} ${pending === 1 ? 'pendente' : 'pendentes'}`;
});

// Alternar status (Pendente/Concluída)
async function toggleStatus(id, currentStatus) {
    const docRef = doc(db, "tasks", id);
    try {
        await updateDoc(docRef, {
            completed: !currentStatus
        });
    } catch (error) {
        console.error("Erro ao atualizar:", error);
    }
}

// Deletar tarefa
async function deleteTask(id) {
    if (confirm("Deseja realmente excluir esta tarefa?")) {
        const docRef = doc(db, "tasks", id);
        try {
            await deleteDoc(docRef);
        } catch (error) {
            console.error("Erro ao deletar:", error);
        }
    }
}

// Limpar concluídas
clearCompletedBtn.onclick = async () => {
    const q = query(tasksCol, where("completed", "==", true));
    const snapshot = await getDocs(q);

    if (snapshot.empty) return;

    const batch = writeBatch(db);
    snapshot.forEach((doc) => {
        batch.delete(doc.ref);
    });

    try {
        await batch.commit();
    } catch (error) {
        console.error("Erro ao limpar concluídas:", error);
    }
};

// ===========================
//  ANOTAÇÕES - CRUD
// ===========================

// Seletores DOM - Anotações
const notesListView = document.getElementById('notes-list-view');
const notesEditorView = document.getElementById('notes-editor-view');
const notesList = document.getElementById('notes-list');
const notesCount = document.getElementById('notes-count');
const newNoteBtn = document.getElementById('new-note-btn');

// Editor
const editorBackBtn = document.getElementById('editor-back-btn');
const editorDeleteBtn = document.getElementById('editor-delete-btn');
const saveStatus = document.getElementById('save-status');
const noteTitleInput = document.getElementById('note-title-input');
const noteContentInput = document.getElementById('note-content-input');
const markdownPreview = document.getElementById('markdown-preview');

// Modos
const modeEditBtn = document.getElementById('mode-edit-btn');
const modePreviewBtn = document.getElementById('mode-preview-btn');
const editorEditPane = document.getElementById('editor-edit-pane');
const editorPreviewPane = document.getElementById('editor-preview-pane');

// Estado do editor
let currentNoteId = null;
let autoSaveTimer = null;
let isSaving = false;

// Configurar o marked.js para segurança
if (typeof marked !== 'undefined') {
    marked.setOptions({
        breaks: true,
        gfm: true
    });
}

// --- LISTAR NOTAS EM TEMPO REAL ---
const notesQuery = query(notesCol, orderBy("createdAt", "desc"));

// Drag & Drop state
let draggedCardId = null;

// Carregar ordem salva do localStorage
function getSavedOrder() {
    try {
        return JSON.parse(localStorage.getItem('taskkel-notes-order')) || [];
    } catch { return []; }
}

function saveOrder() {
    const cards = notesList.querySelectorAll('.note-card');
    const order = Array.from(cards).map(c => c.dataset.id);
    localStorage.setItem('taskkel-notes-order', JSON.stringify(order));
}

onSnapshot(notesQuery, (snapshot) => {
    notesList.innerHTML = '';
    let count = 0;

    if (snapshot.empty) {
        notesList.innerHTML = `
            <div class="notes-empty">
                <i class="fas fa-note-sticky"></i>
                <p>Nenhuma anotação ainda.</p>
                <p style="font-size: 0.8rem; margin-top: 5px;">Clique em "Nova Nota" para começar!</p>
            </div>
        `;
        notesCount.textContent = '0 anotações';
        return;
    }

    // Ordenar notas pela ordem salva no localStorage
    const savedOrder = getSavedOrder();
    const docs = [];
    snapshot.forEach(d => docs.push(d));

    docs.sort((a, b) => {
        const iA = savedOrder.indexOf(a.id);
        const iB = savedOrder.indexOf(b.id);
        // Notas novas (não na ordem salva) vão para o topo
        if (iA === -1 && iB === -1) return 0;
        if (iA === -1) return -1;
        if (iB === -1) return 1;
        return iA - iB;
    });

    docs.forEach((noteDoc) => {
        const note = noteDoc.data();
        const id = noteDoc.id;
        count++;

        const card = document.createElement('div');
        card.className = 'note-card';
        card.dataset.id = id;
        card.draggable = true;

        // Gerar resumo (primeiras 120 chars do conteúdo, sem markdown)
        const preview = stripMarkdown(note.content || '').substring(0, 120);
        const dateStr = note.createdAt ? formatDate(note.createdAt.toDate()) : 'Agora';

        card.innerHTML = `
            <div class="note-card-title">${escapeHtml(note.title || 'Sem título')}</div>
            <div class="note-card-preview">${escapeHtml(preview) || 'Nota vazia...'}</div>
            <div class="note-card-date"><i class="far fa-clock"></i> ${dateStr}</div>
        `;

        // Clique para abrir editor
        card.addEventListener('click', (e) => {
            if (card.classList.contains('dragging')) return;
            openNoteEditor(id, note);
        });

        // --- DRAG & DROP ---
        card.addEventListener('dragstart', (e) => {
            draggedCardId = id;
            card.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', id);
        });

        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            draggedCardId = null;
            // Limpar todos os estados visuais
            notesList.querySelectorAll('.drag-over').forEach(c => c.classList.remove('drag-over'));
        });

        card.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (card.dataset.id !== draggedCardId) {
                card.classList.add('drag-over');
            }
        });

        card.addEventListener('dragleave', () => {
            card.classList.remove('drag-over');
        });

        card.addEventListener('drop', (e) => {
            e.preventDefault();
            card.classList.remove('drag-over');
            const fromId = e.dataTransfer.getData('text/plain');
            const toId = card.dataset.id;
            if (fromId && fromId !== toId) {
                reorderCards(fromId, toId);
            }
        });

        notesList.appendChild(card);
    });

    notesCount.textContent = `${count} ${count === 1 ? 'anotação' : 'anotações'}`;
});

// Reordenar cards no DOM e salvar
function reorderCards(fromId, toId) {
    const cards = Array.from(notesList.querySelectorAll('.note-card'));
    const fromCard = cards.find(c => c.dataset.id === fromId);
    const toCard = cards.find(c => c.dataset.id === toId);
    if (!fromCard || !toCard) return;

    // Inserir antes do card de destino
    notesList.insertBefore(fromCard, toCard);
    saveOrder();
}

// --- CRIAR NOVA NOTA ---
newNoteBtn.addEventListener('click', () => {
    currentNoteId = null;
    noteTitleInput.value = '';
    noteContentInput.value = '';
    markdownPreview.innerHTML = '';
    updateSaveStatus('idle');
    showEditorView();
    setEditorMode('edit');
    noteTitleInput.focus();
});

// --- ABRIR NOTA PARA EDITAR/VISUALIZAR ---
function openNoteEditor(id, note) {
    currentNoteId = id;
    noteTitleInput.value = note.title || '';
    noteContentInput.value = note.content || '';
    renderMarkdownPreview();
    updateSaveStatus('idle');
    showEditorView();
    setEditorMode('preview');
}

// --- AUTO-SAVE (Debounce de 1.5s) ---
function scheduleAutoSave() {
    clearTimeout(autoSaveTimer);
    updateSaveStatus('typing');
    autoSaveTimer = setTimeout(() => {
        saveCurrentNote();
    }, 1500);
}

// Listeners de input para auto-save
noteTitleInput.addEventListener('input', scheduleAutoSave);
noteContentInput.addEventListener('input', scheduleAutoSave);

// Função principal de salvar
async function saveCurrentNote() {
    const title = noteTitleInput.value.trim() || 'Sem título';
    const content = noteContentInput.value;

    // Não salvar nota totalmente vazia sem ID
    if (!currentNoteId && !title && !content.trim()) return;

    if (isSaving) return;
    isSaving = true;
    updateSaveStatus('saving');

    try {
        if (currentNoteId) {
            // Atualizar nota existente
            const docRef = doc(db, "notes", currentNoteId);
            await updateDoc(docRef, {
                title,
                content,
                updatedAt: serverTimestamp()
            });
        } else {
            // Criar nova nota
            const docRef = await addDoc(notesCol, {
                title,
                content,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
            currentNoteId = docRef.id;
        }

        updateSaveStatus('saved');
    } catch (error) {
        console.error("Erro ao salvar nota:", error);
        updateSaveStatus('error');
    } finally {
        isSaving = false;
    }
}

// Status visual do auto-save
function updateSaveStatus(state) {
    const icon = saveStatus.querySelector('i');
    const text = saveStatus.querySelector('span');

    saveStatus.className = 'save-status';

    switch (state) {
        case 'typing':
            icon.className = 'fas fa-circle-dot';
            text.textContent = 'Editando...';
            break;
        case 'saving':
            saveStatus.classList.add('saving');
            icon.className = 'fas fa-cloud-arrow-up';
            text.textContent = 'Salvando...';
            break;
        case 'saved':
            saveStatus.classList.add('saved');
            icon.className = 'fas fa-cloud-check';
            text.textContent = 'Salvo';
            break;
        case 'error':
            saveStatus.classList.add('error');
            icon.className = 'fas fa-triangle-exclamation';
            text.textContent = 'Erro';
            break;
        default:
            icon.className = 'fas fa-cloud-arrow-up';
            text.textContent = 'Salvo';
            break;
    }
}

// --- EXCLUIR NOTA ---
editorDeleteBtn.addEventListener('click', async () => {
    if (!currentNoteId) {
        // Nota nova não salva, apenas volta
        showListView();
        return;
    }

    if (confirm("Deseja realmente excluir esta anotação?")) {
        try {
            clearTimeout(autoSaveTimer);
            const docRef = doc(db, "notes", currentNoteId);
            await deleteDoc(docRef);
            currentNoteId = null;
            showListView();
        } catch (error) {
            console.error("Erro ao excluir nota:", error);
        }
    }
});

// --- VOLTAR (salva antes de fechar) ---
editorBackBtn.addEventListener('click', async () => {
    clearTimeout(autoSaveTimer);
    await saveCurrentNote();
    showListView();
});

// --- ALTERNÂNCIA ENTRE MODOS (Editar / Visualizar) ---
modeEditBtn.addEventListener('click', () => setEditorMode('edit'));
modePreviewBtn.addEventListener('click', () => setEditorMode('preview'));

function setEditorMode(mode) {
    if (mode === 'edit') {
        modeEditBtn.classList.add('active');
        modePreviewBtn.classList.remove('active');
        editorEditPane.classList.remove('hidden');
        editorPreviewPane.classList.add('hidden');
    } else {
        modeEditBtn.classList.remove('active');
        modePreviewBtn.classList.add('active');
        editorEditPane.classList.add('hidden');
        editorPreviewPane.classList.remove('hidden');
        renderMarkdownPreview();
    }
}

function renderMarkdownPreview() {
    const content = noteContentInput.value;

    if (!content.trim()) {
        markdownPreview.innerHTML = `
            <div class="markdown-empty">
                <i class="fas fa-eye-slash"></i>
                <p>Nada para visualizar ainda.</p>
            </div>
        `;
        return;
    }

    if (typeof marked !== 'undefined') {
        markdownPreview.innerHTML = marked.parse(content);
    } else {
        markdownPreview.innerHTML = `<p>${escapeHtml(content)}</p>`;
    }
}

// --- NAVEGAÇÃO ENTRE VISTAS (Fullscreen Overlay) ---
function showEditorView() {
    notesEditorView.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function showListView() {
    notesEditorView.classList.remove('active');
    document.body.style.overflow = '';
}

// ===========================
//  UTILITÁRIOS
// ===========================

// Sanitizar HTML para evitar XSS
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Remover sintaxe Markdown para gerar previews limpos
function stripMarkdown(md) {
    return md
        .replace(/#{1,6}\s?/g, '')        // títulos
        .replace(/\*\*|__/g, '')           // negrito
        .replace(/\*|_/g, '')              // itálico
        .replace(/`{1,3}[^`]*`{1,3}/g, '') // código
        .replace(/!\[.*?\]\(.*?\)/g, '')   // imagens
        .replace(/\[([^\]]*)\]\(.*?\)/g, '$1') // links
        .replace(/>\s?/g, '')              // blockquotes
        .replace(/-{3,}/g, '')             // hr
        .replace(/\n/g, ' ')              // quebras de linha
        .trim();
}

// Formatar data
function formatDate(date) {
    const now = new Date();
    const diff = now - date;
    const mins = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (mins < 1) return 'Agora mesmo';
    if (mins < 60) return `${mins} min atrás`;
    if (hours < 24) return `${hours}h atrás`;
    if (days < 7) return `${days}d atrás`;

    return date.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
}

// Feedback visual se as credenciais estiverem vazias
window.addEventListener('load', () => {
    if (!firebaseConfig.apiKey) {
        console.warn("Taskkel: Credenciais do Firebase não detectadas no app.js");
        loader.innerHTML = `
            <p style="color: #ff4b2b">⚠️ Configuração Necessária</p>
            <p style="font-size: 0.8rem; margin-top: 10px;">Edite o arquivo <code>app.js</code> e insira suas credenciais do Firebase SDK.</p>
        `;
    }
});
