const SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const RX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const TX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
const DEVICE_NAME = "PicoW_Robot";

let rxChar;
let txChar;
let bleDevice;
let bleServer;
let notificationChar = null;
let envChart;
let airChart;

const maxDataPoints = 10;
const labels = [];
const tempData = [];
const humData = [];
const airData = [];

const GRID_SIZE = 40;
const STEPS_PER_GRID = 10;

const plannerCanvas = document.getElementById("planner-canvas");
const plannerCtx = plannerCanvas.getContext("2d");

let pathPoints = [];
let pathCommands = [];
let robotAngle = null;

window.addEventListener("load", () => {
    initCharts();
    initPlannerCanvas();
    redrawPlanner();
});

window.addEventListener("resize", () => {
    initPlannerCanvas();
    redrawPlanner();
});

plannerCanvas.addEventListener("mousedown", (e) => {
    const rect = plannerCanvas.getBoundingClientRect();
    const x = Math.round((e.clientX - rect.left) / GRID_SIZE) * GRID_SIZE;
    const y = Math.round((e.clientY - rect.top) / GRID_SIZE) * GRID_SIZE;

    pathPoints.push({ x, y });

    if (pathPoints.length > 1) {
        generateCommands();
    }

    redrawPlanner();
});

document.getElementById("connect").addEventListener("click", async () => {
    try {
        await connectRobot();
    } catch (error) {
        console.log(error);
    }
});

function initCharts() {
    envChart = new Chart(document.getElementById("envChart"), {
        type: "line",
        data: {
            labels,
            datasets: [
                {
                    label: "Temp",
                    data: tempData,
                    borderColor: "#ff6384",
                    backgroundColor: "rgba(255, 99, 132, 0.2)",
                    fill: true,
                    tension: 0.3,
                    pointRadius: 2
                },
                {
                    label: "Hum",
                    data: humData,
                    borderColor: "#36a2eb",
                    backgroundColor: "rgba(54, 162, 235, 0.2)",
                    fill: true,
                    tension: 0.3,
                    pointRadius: 2
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { x: { display: false } }
        }
    });

    airChart = new Chart(document.getElementById("airChart"), {
        type: "line",
        data: {
            labels,
            datasets: [
                {
                    label: "Air",
                    data: airData,
                    borderColor: "#4bc0c0",
                    backgroundColor: "rgba(75, 192, 192, 0.3)",
                    fill: true,
                    tension: 0.3
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { x: { display: false } }
        }
    });
}

function updateSafety(t, h, a) {
    const tempLimit = 32;
    const humLimit = 80;
    const airLimit = 16000;

    const isDanger = t > tempLimit || h > humLimit || a > airLimit;
    const gLed = document.getElementById("led-green");
    const rLed = document.getElementById("led-red");
    const msg = document.getElementById("alert-msg");

    if (isDanger) {
        gLed.classList.remove("blinking");
        rLed.classList.add("blinking");

        if (t > tempLimit) {
            msg.innerText = "DANGER: High Temp!";
        } else if (h > humLimit) {
            msg.innerText = "DANGER: High Humidity!";
        } else if (a > airLimit) {
            msg.innerText = "DANGER: Smoke Detected!";
        }

        msg.classList.add("alert-danger");
    } else {
        gLed.classList.add("blinking");
        rLed.classList.remove("blinking");
        msg.innerText = "Status: Normal";
        msg.classList.remove("alert-danger");
    }
}

async function connectRobot() {
    if (bleDevice?.gatt?.connected && rxChar && txChar) {
        updateConnectionUI(true);
        return;
    }

    bleDevice = await navigator.bluetooth.requestDevice({
        filters: [{ name: DEVICE_NAME }],
        optionalServices: [SERVICE_UUID]
    });

    bleServer = await bleDevice.gatt.connect();
    const service = await bleServer.getPrimaryService(SERVICE_UUID);

    rxChar = await service.getCharacteristic(RX_UUID);
    txChar = await service.getCharacteristic(TX_UUID);

    bleDevice.removeEventListener("gattserverdisconnected", handleDisconnected);
    bleDevice.addEventListener("gattserverdisconnected", handleDisconnected);

    if (notificationChar !== txChar) {
        txChar.addEventListener("characteristicvaluechanged", handleIncomingData);
        notificationChar = txChar;
    }

    await txChar.startNotifications();
    updateConnectionUI(true);
}

function updateConnectionUI(isConnected) {
    document.getElementById("connect").innerText = isConnected ? "CONNECTED" : "Connect to Robot";
    document.getElementById("status-dot").classList.toggle("active", isConnected);
    document.getElementById("planner-status").innerText = isConnected ? "Status: Connected" : "Status: Not Connected";
}

function handleDisconnected() {
    bleServer = null;
    rxChar = null;
    txChar = null;
    notificationChar = null;
    updateConnectionUI(false);
}

function handleIncomingData(e) {
    const value = new TextDecoder().decode(e.target.value);
    const parts = value.split(",");

    let nT = document.getElementById("temp").innerText;
    let nH = document.getElementById("hum").innerText;
    let nA = document.getElementById("air").innerText;

    parts.forEach((part) => {
        if (part.startsWith("T:")) {
            nT = part.substring(2);
            document.getElementById("temp").innerText = nT;
        }

        if (part.startsWith("H:")) {
            nH = part.substring(2);
            document.getElementById("hum").innerText = nH;
        }

        if (part.startsWith("A:")) {
            nA = part.substring(2);
            document.getElementById("air").innerText = nA;
        }
    });

    const tv = parseFloat(nT);
    const hv = parseFloat(nH);
    const av = parseFloat(nA);

    if ([tv, hv, av].every((num) => !Number.isNaN(num))) {
        updateSafety(tv, hv, av);

        labels.push(new Date().toLocaleTimeString());
        tempData.push(tv);
        humData.push(hv);
        airData.push(av);

        if (labels.length > maxDataPoints) {
            labels.shift();
            tempData.shift();
            humData.shift();
            airData.shift();
        }

        envChart.update("none");
        airChart.update("none");
    }
}

async function send(cmd) {
    if (rxChar) {
        await rxChar.writeValue(new TextEncoder().encode(cmd));
    }
}

function initPlannerCanvas() {
    const container = document.getElementById("planner-container");
    plannerCanvas.width = container.clientWidth;
    plannerCanvas.height = container.clientHeight;
}

function redrawPlanner() {
    plannerCtx.clearRect(0, 0, plannerCanvas.width, plannerCanvas.height);

    if (pathPoints.length === 0) {
        return;
    }

    plannerCtx.beginPath();
    plannerCtx.moveTo(pathPoints[0].x, pathPoints[0].y);
    pathPoints.forEach((point) => plannerCtx.lineTo(point.x, point.y));
    plannerCtx.strokeStyle = "#4f46e5";
    plannerCtx.lineWidth = 4;
    plannerCtx.stroke();

    pathPoints.forEach((point, index) => {
        plannerCtx.beginPath();
        plannerCtx.arc(point.x, point.y, index === 0 ? 8 : 5, 0, Math.PI * 2);
        plannerCtx.fillStyle = index === 0 ? "green" : "#4f46e5";
        plannerCtx.fill();
    });
}

function generateCommands() {
    pathCommands = [];
    robotAngle = null;

    for (let i = 1; i < pathPoints.length; i += 1) {
        const p1 = pathPoints[i - 1];
        const p2 = pathPoints[i];

        let angle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
        if (angle < 0) {
            angle += 360;
        }

        if (robotAngle === null) {
            robotAngle = angle;
        } else {
            let diff = angle - robotAngle;

            if (diff > 180) {
                diff -= 360;
            }

            if (diff < -180) {
                diff += 360;
            }

            if (Math.abs(diff) > 5) {
                const turnSteps = Math.round((Math.abs(diff) / 90) * 5);
                pathCommands.push({ dir: diff > 0 ? "B" : "C", steps: turnSteps });
                robotAngle = angle;
            }
        }

        const dist = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
        const moveSteps = Math.round((dist / GRID_SIZE) * STEPS_PER_GRID);
        pathCommands.push({ dir: "A", steps: moveSteps });
    }
}

async function plannerConnect() {
    try {
        await connectRobot();
    } catch (e) {
        alert("Bluetooth Error: " + e);
    }
}

async function sendPath() {
    if (!rxChar) {
        alert("Connect first!");
        return;
    }

    let str = "";
    pathCommands.forEach((cmd) => {
        str += cmd.dir + "," + cmd.steps + ";";
    });
    str += "END";

    await rxChar.writeValue(new TextEncoder().encode(str));
    alert("Path Sent!");
}

async function runRobot() {
    if (!rxChar) {
        alert("Connect first!");
        return;
    }

    await rxChar.writeValue(new TextEncoder().encode("RUN"));
}

function resetPlanner() {
    pathPoints = [];
    pathCommands = [];
    redrawPlanner();
}

function showPage(page) {
    const control = document.getElementById("control-page");
    const planner = document.getElementById("planner-page");
    const tabControl = document.getElementById("tab-control");
    const tabPlanner = document.getElementById("tab-planner");

    if (page === "control") {
        control.classList.remove("hidden");
        planner.classList.add("hidden");
        tabControl.classList.add("active");
        tabPlanner.classList.remove("active");
    } else {
        control.classList.add("hidden");
        planner.classList.remove("hidden");
        tabPlanner.classList.add("active");
        tabControl.classList.remove("active");
        initPlannerCanvas();
        redrawPlanner();
    }
}
