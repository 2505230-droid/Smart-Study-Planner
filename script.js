// Get elements from HTML
const taskForm = document.getElementById("taskForm");
const taskName = document.getElementById("taskName");
const subject = document.getElementById("subject");
const deadline = document.getElementById("deadline");
const priority = document.getElementById("priority");
const editId = document.getElementById("editId");
const taskList = document.getElementById("taskList");
const filter = document.getElementById("filter");

// Get saved tasks from LocalStorage
let tasks = JSON.parse(localStorage.getItem("studyTasks")) || [];

// Display tasks when the page loads
displayTasks();
updateDashboard();
updateProgress();

// Add or update a task
taskForm.addEventListener("submit", function (event) {
    event.preventDefault();

    if (editId.value === "") {
        const task = {
            id: Date.now(),
            name: taskName.value,
            subject: subject.value,
            deadline: deadline.value,
            priority: priority.value,
            completed: false
        };

        tasks.push(task);
    } else {
        const id = Number(editId.value);

        tasks = tasks.map(function (task) {
            if (task.id === id) {
                task.name = taskName.value;
                task.subject = subject.value;
                task.deadline = deadline.value;
                task.priority = priority.value;
            }
            return task;
        });
    }

    saveTasks();
    taskForm.reset();
    editId.value = "";
    document.getElementById("saveBtn").textContent = "Add Task";
    displayTasks();
    updateDashboard();
    updateProgress();
});

// Save tasks in LocalStorage
function saveTasks() {
    localStorage.setItem("studyTasks", JSON.stringify(tasks));
}

// Display tasks
function displayTasks() {
    taskList.innerHTML = "";

    let filteredTasks = tasks;

    if (filter.value === "Pending") {
        filteredTasks = tasks.filter(function (task) {
            return task.completed === false;
        });
    } else if (filter.value === "Completed") {
        filteredTasks = tasks.filter(function (task) {
            return task.completed === true;
        });
    }

    if (filteredTasks.length === 0) {
        taskList.innerHTML = '<p class="empty-message">No tasks to show.</p>';
        return;
    }

    filteredTasks.forEach(function (task) {
        const taskDiv = document.createElement("div");
        taskDiv.className = "task";

        if (task.completed) {
            taskDiv.classList.add("completed");
        }

        taskDiv.innerHTML = `
            <h3>${task.name}</h3>
            <p><b>Subject:</b> ${task.subject}</p>
            <p><b>Deadline:</b> ${task.deadline}</p>
            <p><b>Priority:</b> ${task.priority}</p>
            <p><b>Status:</b> ${task.completed ? "Completed" : "Pending"}</p>
            <div class="task-actions">
                <button class="done-btn" onclick="toggleTask(${task.id})">
                    ${task.completed ? "Mark Pending" : "Mark Completed"}
                </button>
                <button onclick="editTask(${task.id})">Edit</button>
                <button class="delete-btn" onclick="deleteTask(${task.id})">Delete</button>
            </div>
        `;

        taskList.appendChild(taskDiv);
    });
}

// Mark task as completed or pending
function toggleTask(id) {
    tasks = tasks.map(function (task) {
        if (task.id === id) {
            task.completed = !task.completed;
        }
        return task;
    });

    saveTasks();
    displayTasks();
    updateDashboard();
    updateProgress();
}

// Edit a task
function editTask(id) {
    const task = tasks.find(function (task) {
        return task.id === id;
    });

    taskName.value = task.name;
    subject.value = task.subject;
    deadline.value = task.deadline;
    priority.value = task.priority;
    editId.value = task.id;

    document.getElementById("saveBtn").textContent = "Update Task";
    window.scrollTo({ top: 0, behavior: "smooth" });
}

// Delete a task
function deleteTask(id) {
    tasks = tasks.filter(function (task) {
        return task.id !== id;
    });

    saveTasks();
    displayTasks();
    updateDashboard();
    updateProgress();
}

// Update dashboard numbers
function updateDashboard() {
    const completed = tasks.filter(function (task) {
        return task.completed;
    }).length;

    const pending = tasks.length - completed;
    let percentage = 0;

    if (tasks.length > 0) {
        percentage = Math.round((completed / tasks.length) * 100);
    }

    document.getElementById("totalTasks").textContent = tasks.length;
    document.getElementById("completedTasks").textContent = completed;
    document.getElementById("pendingTasks").textContent = pending;
    document.getElementById("progress").textContent = percentage + "%";
}

// Update today's and this week's progress
function updateProgress() {
    const today = new Date();
    const todayDate = getDateString(today);

    const startOfWeek = new Date(today);
    startOfWeek.setHours(0, 0, 0, 0);
    startOfWeek.setDate(today.getDate() - today.getDay());

    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 7);

    const todayTasks = tasks.filter(function (task) {
        return task.deadline === todayDate;
    });

    const weekTasks = tasks.filter(function (task) {
        const taskDate = new Date(task.deadline + "T00:00:00");
        return taskDate >= startOfWeek && taskDate < endOfWeek;
    });

    const todayCompleted = todayTasks.filter(function (task) {
        return task.completed;
    }).length;

    const weekCompleted = weekTasks.filter(function (task) {
        return task.completed;
    }).length;

    document.getElementById("todayProgress").textContent =
        todayCompleted + " of " + todayTasks.length + " tasks completed";

    document.getElementById("weekProgress").textContent =
        weekCompleted + " of " + weekTasks.length + " tasks completed";
}

// Convert date to YYYY-MM-DD
function getDateString(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return year + "-" + month + "-" + day;
}

// Change task filter
filter.addEventListener("change", function () {
    displayTasks();
});

// Dark and light mode
const themeBtn = document.getElementById("themeBtn");

themeBtn.addEventListener("click", function () {
    document.body.classList.toggle("dark");

    if (document.body.classList.contains("dark")) {
        themeBtn.textContent = "Light Mode";
        localStorage.setItem("studyTheme", "dark");
    } else {
        themeBtn.textContent = "Dark Mode";
        localStorage.setItem("studyTheme", "light");
    }
});

// Load saved theme
if (localStorage.getItem("studyTheme") === "dark") {
    document.body.classList.add("dark");
    themeBtn.textContent = "Light Mode";
}

// Pomodoro timer
let timeLeft = 25 * 60;
let timerInterval = null;
let isStudyTime = true;

const timerDisplay = document.getElementById("timer");
const timerMode = document.getElementById("timerMode");

function showTime() {
    const minutes = Math.floor(timeLeft / 60);
    const seconds = timeLeft % 60;

    timerDisplay.textContent =
        String(minutes).padStart(2, "0") + ":" +
        String(seconds).padStart(2, "0");
}

document.getElementById("startBtn").addEventListener("click", function () {
    if (timerInterval !== null) {
        return;
    }

    timerInterval = setInterval(function () {
        timeLeft--;
        showTime();

        if (timeLeft <= 0) {
            clearInterval(timerInterval);
            timerInterval = null;

            if (isStudyTime) {
                alert("Study time is over. Take a 5-minute break!");
                isStudyTime = false;
                timeLeft = 5 * 60;
                timerMode.textContent = "Break Time";
            } else {
                alert("Break is over. Time to study!");
                isStudyTime = true;
                timeLeft = 25 * 60;
                timerMode.textContent = "Study Time";
            }

            showTime();
        }
    }, 1000);
});

document.getElementById("pauseBtn").addEventListener("click", function () {
    clearInterval(timerInterval);
    timerInterval = null;
});

document.getElementById("resetBtn").addEventListener("click", function () {
    clearInterval(timerInterval);
    timerInterval = null;
    isStudyTime = true;
    timeLeft = 25 * 60;
    timerMode.textContent = "Study Time";
    showTime();
});

showTime();
