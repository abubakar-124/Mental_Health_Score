<div align="center">

# 🧠 Student Mental Health Prediction

**Estimate a student's mental health score from their daily habits and social media use.**

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-1.6.1-F7931E?logo=scikitlearn&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?logo=javascript&logoColor=black)

<img src="docs/screenshot.png" alt="The prediction form next to a result card showing a score of 5.63 out of 10" width="800">

</div>

## About

Enter a few details about a student's typical day, such as sleep, study time, physical activity and social media use. A Random Forest model then predicts a mental health score, where higher is better.

The project has two parts: a FastAPI backend that serves the model, and a frontend in plain HTML, CSS and JavaScript.

> [!IMPORTANT]
> This is a machine learning project, not a medical tool. The score is a statistical estimate and not a diagnosis. If you are finding things hard, please talk to someone you trust or a mental health professional.

## Features

- 🎯 **Instant predictions** shown on an animated score gauge
- 🕒 **Live 24-hour bar** that fills as you adjust the daily habit sliders
- ✅ **Clear validation** with a message beside each field that needs fixing
- 🔌 **Helpful errors** that tell a stopped server apart from a failed prediction
- 📱 **Responsive layout** for phones, tablets and desktops

## How it works

```mermaid
flowchart LR
    A[Web form] -->|POST /predict| B[FastAPI]
    B --> C[Validate input]
    C --> D[Scale and encode]
    D --> E[Random Forest]
    E -->|Predicted score| A
```

The saved scikit-learn pipeline handles all preprocessing:

| Data | Preprocessing |
|---|---|
| Study hours | Log transform, then standard scaling |
| Other numeric fields | Standard scaling |
| Stress level | Ordinal encoding, from Low to Very High |
| Gender, academic level, platform, purpose, country group | One-hot encoding |

## Project structure

```text
.
├── index.html
├── styles.css
├── script.js
├── docs/
│   └── screenshot.png
└── backend/
    ├── main.py
    ├── requirements.txt
    └── Mental_Health_Model.pkl
```

## Run it locally

**1. Clone the repository**

```bash
git clone https://github.com/YOUR-USERNAME/YOUR-REPO.git
cd YOUR-REPO/backend
```

**2. Create a virtual environment**

```bash
python -m venv venv
venv\Scripts\activate         # Windows
source venv/bin/activate      # macOS and Linux
```

**3. Install the packages and start the API**

```bash
pip install -r requirements.txt
uvicorn main:app --reload
```

**4. Open the frontend**

Check that `API_URL` at the top of `script.js` points to your local API, then open `index.html` in a browser.

```js
const API_URL = "http://127.0.0.1:8000";
```

> [!NOTE]
> Keep scikit-learn at version 1.6.1. The model was saved with that version and may not load in newer ones.

## API

Interactive documentation is available at `http://127.0.0.1:8000/docs` while the API is running.

### `POST /predict`

**Request**

```json
{
  "age": 20,
  "gender": "Male",
  "country": "Pakistan",
  "academic_level": "Undergraduate",
  "most_used_platform": "Instagram",
  "purpose_of_use": "Entertainment",
  "avg_daily_usage_hours": 5,
  "daily_unlocks": 150,
  "study_hours": 3,
  "physical_activity_hours": 1.5,
  "sleep_hours_per_night": 7,
  "stress_level": "Medium"
}
```

**Response**

```json
{
  "predicted_mental_health_score": 5.63
}
```

<details>
<summary><b>All input fields</b></summary>

<br>

| Field | Type | Accepted values |
|---|---|---|
| `age` | integer | 10 to 100 |
| `gender` | string | `Male`, `Female` |
| `country` | string | Any country |
| `academic_level` | string | `High School`, `Undergraduate`, `Graduate` |
| `most_used_platform` | string | `Facebook`, `Instagram`, `KakaoTalk`, `LINE`, `LinkedIn`, `Snapchat`, `TikTok`, `Twitter`, `VKontakte`, `WeChat`, `WhatsApp`, `YouTube` |
| `purpose_of_use` | string | `Education`, `Entertainment`, `Networking`, `News` |
| `avg_daily_usage_hours` | number | 0 to 24 |
| `daily_unlocks` | integer | 0 or more |
| `study_hours` | number | Above 0, up to 24 |
| `physical_activity_hours` | number | 0 to 24 |
| `sleep_hours_per_night` | number | 0 to 24 |
| `stress_level` | string | `Low`, `Medium`, `High`, `Very High` |

</details>

## Limitations

- **Study hours can't be 0**, because the model takes the logarithm of this value. The form asks for at least 0.1.
- **Only nine countries are modelled by name:** Australia, Canada, France, Germany, India, Mexico, Turkey, the UK and the USA. All others are grouped as "Other".
- **The model learned mostly from students around 21 years old**, so predictions for much younger or older people are less reliable.

## Deployment

| Part | Host | Setting |
|---|---|---|
| Backend | Vercel | Set **Root Directory** to `backend` |
| Frontend | GitHub Pages | Deploy from the `main` branch, `/ (root)` folder |

After deploying the backend, set `API_URL` in `script.js` to its public address, with no slash at the end.
