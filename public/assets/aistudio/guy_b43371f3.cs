using System;
using System.Collections.Generic;
using Photon.Pun;
using Photon.VR;
using Photon.Realtime;
using Photon.Voice.Unity;
using UnityEngine;

public class guy : MonoBehaviour
{
    public Transform xrOrigin;
    public Transform molotovSpawnPosition;
    public Transform grenadeSpawnPosition;
    public Transform ragdollSpawnPosition;

    public GameObject CurrentSpawnedPlayer;

    public bool ShowLeaderBoard;

    public List<GameObject> Cameras;
    public GameObject CurrentCamera;

    public Recorder currentrecorder;
    public List<AudioClip> clips;

    //private string spoofplayfabid;
    //private string spoofoculususername;
    //private string spoofappscoped;

    // Auth
    //private string pfid;
    //private string session_token;
    //private string username;
    //private string integritytoken;
    private string LeaderBoard;
    private string userName;

    private float redValue = 0f;
    private float greenValue = 0f;
    private float blueValue = 0f;

    private int currentPage = 0;

    // =========================================================
    // NAME MODS FIELDS
    // =========================================================
    private bool isRgbNameActive = false;
    private Color rgbColor = Color.white;

    private bool NameLag;
    private float NameLagTimer = 0f;
    private float NameLagIn = 0.1f;
    private int Lagstep = 0;
    private string NameVar = "";
    private List<string> lagNames = new List<string> { "LagName1", "LagName2" };

    // =========================================================
    // RAINBOW
    // =========================================================

    private bool isRainbowOn = false;
    private float rainbowBrightness = 1f;
    private float rainbowHue = 0f;

    // =========================================================
    // STROBE
    // =========================================================

    private bool isStrobeOn = false;
    private float strobeSpeed = 5f;
    private float strobeTimer = 0f;
    private bool strobeState = true;

    // 0 = Normal Color
    // 1 = Black & White
    private int strobeMode = 0;

    // =========================================================
    // PHOTON PREFAB DETECTOR
    // =========================================================

    private readonly List<GameObject> photonPrefabs =
        new List<GameObject>();

    // Keeps track of which prefabs have 1/sec spawning enabled.
    private readonly Dictionary<string, bool> prefabSpamStates =
        new Dictionary<string, bool>();

    // Each prefab gets its own timer.
    private readonly Dictionary<string, float> prefabSpamTimers =
        new Dictionary<string, float>();

    private Vector2 prefabScrollPosition;

    // =========================================================
    // UNITY
    // =========================================================

    private void Start()
    {
        if (PlayerPrefs.HasKey("Username"))
        {
            userName =
                PlayerPrefs.GetString("Username");

            if (PhotonNetwork.LocalPlayer != null)
            {
                PhotonNetwork.LocalPlayer.NickName =
                    userName;
            }
        }

        DetectPhotonPrefabs();
    }

    private void OnDestroy()
    {
        // No lobby callbacks are registered.
    }

    // =========================================================
    // GUI
    // =========================================================

    private void OnGUI()
    {
        GUILayout.Label(
            $"Players online: {PhotonNetwork.CountOfPlayers}"
        );

        if (GUILayout.Button("Back Home"))
        {
            currentPage = 0;
        }

        GUILayout.Space(5);

        switch (currentPage)
        {
            case 0:
                DrawMainPage();
                break;

            case 1:
                DrawNamePage();
                break;

            case 2:
                DrawColorPage();
                break;

            case 3:
                DrawSpawnPage();
                break;

            case 4:
                Filler();
                break;

            case 5:
                DrawPOVPage();
                break;

            case 6:
                DrawSoundboardPage();
                break;
        }
    }

    // =========================================================
    // MAIN PAGE
    // =========================================================

    private void Filler()
    {
        GUILayout.Label("filler");
    }

    private void DrawMainPage()
    {
        if (GUILayout.Button("Name Mods"))
        {
            currentPage = 1;
        }

        if (GUILayout.Button("Color Mods"))
        {
            currentPage = 2;
        }

        if (GUILayout.Button("Spawn Mods"))
        {
            currentPage = 3;
        }

        if (GUILayout.Button("Camera POVS"))
        {
            currentPage = 5;
        }

        if (GUILayout.Button("Sounds"))
        {
            currentPage = 6;
        }
    }

    // =========================================================
    // NAME PAGE
    // =========================================================

    private void DrawNamePage()
    {
        GUILayout.Label("Leader Board");

        LeaderBoard =
            GUILayout.TextArea(
                LeaderBoard,
                GUILayout.Height(100)
            );

        GUILayout.Space(10);

        GUILayout.Label("Name");

        userName =
            GUILayout.TextField(userName);

        if (GUILayout.Button("Set Name"))
        {
            if (PhotonNetwork.IsConnected)
            {
                PhotonVRManager.SetUsername(
                    userName
                );
            }
        }

        if (GUILayout.Button("Set TungySahur Name"))
        {
            if (PhotonNetwork.IsConnected)
            {
                PhotonVRManager.SetUsername("TungySahur");
            }
        }

        GUILayout.Space(10);
        string rgbNameText = isRgbNameActive ? "Disable RGB Name" : "Enable RGB Name";
        if (GUILayout.Button(rgbNameText))
        {
            isRgbNameActive = !isRgbNameActive;
        }

        GUILayout.Space(10);

        GUILayout.Label("Name Lag Mods");
        NameLag = GUILayout.Toggle(NameLag, "Enable Name Lag");

        GUILayout.Label($"Speed (Seconds): {NameLagIn:F2}");
        NameLagIn = GUILayout.HorizontalSlider(NameLagIn, 0.01f, 2f);

        for (int i = 0; i < lagNames.Count; i++)
        {
            GUILayout.BeginHorizontal();
            GUILayout.Label($"Name {i + 1}:", GUILayout.Width(60));
            lagNames[i] = GUILayout.TextField(lagNames[i]);

            if (GUILayout.Button("X", GUILayout.Width(25)) && lagNames.Count > 1)
            {
                lagNames.RemoveAt(i);
                if (Lagstep >= lagNames.Count) Lagstep = 0;
            }
            GUILayout.EndHorizontal();
        }

        if (GUILayout.Button("Add Name"))
        {
            lagNames.Add($"NewName{lagNames.Count + 1}");
        }
    }

    // =========================================================
    // COLOR PAGE
    // =========================================================

    private void DrawColorPage()
    {
        GUILayout.Label("Color");

        GUILayout.Label("Red");

        redValue =
            GUILayout.HorizontalSlider(
                redValue,
                0f,
                20f
            );

        GUILayout.Label("Green");

        greenValue =
            GUILayout.HorizontalSlider(
                greenValue,
                0f,
                20f
            );

        GUILayout.Label("Blue");

        blueValue =
            GUILayout.HorizontalSlider(
                blueValue,
                0f,
                20f
            );

        GUILayout.Label(
            $"R: {redValue:F2}  " +
            $"G: {greenValue:F2}  " +
            $"B: {blueValue:F2}"
        );

        if (GUILayout.Button("Set Color"))
        {
            PhotonVRManager.SetColour(
                new Color(
                    redValue,
                    greenValue,
                    blueValue
                )
            );
        }

        GUILayout.Space(15);

        GUILayout.Label("Rainbow Color");

        if (GUILayout.Button(
            isRainbowOn
                ? "Stop Rainbow"
                : "Start Rainbow"))
        {
            isRainbowOn =
                !isRainbowOn;

            if (isRainbowOn)
            {
                isStrobeOn = false;
            }
        }

        GUILayout.Label("Brightness");

        rainbowBrightness =
            GUILayout.HorizontalSlider(
                rainbowBrightness,
                0f,
                1f
            );

        GUILayout.Label(
            $"Brightness: {rainbowBrightness:F2}"
        );

        GUILayout.Space(15);

        DrawStrobeSettings();
    }

    private void DrawStrobeSettings()
    {
        GUILayout.Label(
            "Strobe Settings"
        );

        bool newStrobeState =
            GUILayout.Toggle(
                isStrobeOn,
                "Enable Strobe"
            );

        if (newStrobeState != isStrobeOn)
        {
            isStrobeOn =
                newStrobeState;

            if (isStrobeOn)
            {
                isRainbowOn = false;
            }
        }

        GUILayout.Label(
            "Strobe Speed"
        );

        strobeSpeed =
            GUILayout.HorizontalSlider(
                strobeSpeed,
                0.1f,
                50f
            );

        GUILayout.Label(
            $"{strobeSpeed:F1} flashes/sec"
        );

        GUILayout.Space(10);

        GUILayout.Label(
            "Strobe Mode"
        );

        if (GUILayout.Toggle(
            strobeMode == 0,
            "Normal Color Strobe"))
        {
            strobeMode = 0;
        }

        if (GUILayout.Toggle(
            strobeMode == 1,
            "Black & White Strobe"))
        {
            strobeMode = 1;
        }
    }

    // =========================================================
    // SPAWN PAGE
    // =========================================================

    private void DrawSpawnPage()
    {
        GUILayout.Label(
            "PhotonView Prefabs"
        );

        GUILayout.Label(
            $"Detected: {photonPrefabs.Count}"
        );

        GUILayout.BeginHorizontal();

        if (GUILayout.Button(
            "Refresh Prefabs"))
        {
            DetectPhotonPrefabs();
        }

        if (GUILayout.Button(
            "Stop All Spam"))
        {
            StopAllPrefabSpam();
        }

        GUILayout.EndHorizontal();

        GUILayout.Space(10);

        if (photonPrefabs.Count == 0)
        {
            GUILayout.Label(
                "No PhotonView prefabs found."
            );

            GUILayout.Label(
                "Prefabs must be inside a Resources folder."
            );

            return;
        }

        // -----------------------------------------------------
        // SCROLL VIEW
        // -----------------------------------------------------

        prefabScrollPosition =
            GUILayout.BeginScrollView(
                prefabScrollPosition,
                GUILayout.Height(350)
            );

        foreach (GameObject prefab in photonPrefabs)
        {
            if (prefab == null)
            {
                continue;
            }

            DrawPrefabEntry(prefab);

            GUILayout.Space(5);
        }

        GUILayout.EndScrollView();
    }

    // =========================================================
    // PREFAB ENTRY
    // =========================================================

    private void DrawPrefabEntry(
        GameObject prefab)
    {
        string prefabName =
            prefab.name;

        bool isSpamming =
            prefabSpamStates.ContainsKey(
                prefabName
            ) &&
            prefabSpamStates[prefabName];

        GUILayout.BeginVertical(
            GUI.skin.box
        );

        GUILayout.Label(
            prefabName
        );

        GUILayout.BeginHorizontal();

        // -----------------------------------------------------
        // SPAWN ONCE
        // -----------------------------------------------------

        if (GUILayout.Button(
            "Spawn",
            GUILayout.Height(30)
        ))
        {
            SpawnPrefab(prefab);
        }

        // -----------------------------------------------------
        // SPAM TOGGLE
        // -----------------------------------------------------

        string spamText =
            isSpamming
                ? "Stop Spam"
                : "Spam (1/sec)";

        if (GUILayout.Button(
            spamText,
            GUILayout.Height(30)
        ))
        {
            TogglePrefabSpam(
                prefabName
            );
        }

        GUILayout.EndHorizontal();

        GUILayout.Label(
            isSpamming
                ? "Status: Spawning once per second"
                : "Status: Stopped"
        );

        GUILayout.EndVertical();
    }

    // =========================================================
    // DETECT PHOTON PREFABS
    // =========================================================

    private void DetectPhotonPrefabs()
    {
        photonPrefabs.Clear();

        GameObject[] resourcesPrefabs =
            Resources.LoadAll<GameObject>("");

        foreach (GameObject prefab in resourcesPrefabs)
        {
            if (prefab == null)
            {
                continue;
            }

            PhotonView photonView =
                prefab.GetComponent<PhotonView>();

            if (photonView == null)
            {
                continue;
            }

            if (!photonPrefabs.Contains(prefab))
            {
                photonPrefabs.Add(prefab);
            }

            if (!prefabSpamStates.ContainsKey(
                prefab.name))
            {
                prefabSpamStates.Add(
                    prefab.name,
                    false
                );
            }

            if (!prefabSpamTimers.ContainsKey(
                prefab.name))
            {
                prefabSpamTimers.Add(
                    prefab.name,
                    0f
                );
            }
        }

        photonPrefabs.Sort(
            (a, b) =>
                string.Compare(
                    a.name,
                    b.name,
                    StringComparison.OrdinalIgnoreCase
                )
        );

        Debug.Log(
            $"Detected {photonPrefabs.Count} PhotonView prefabs."
        );
    }

    // =========================================================
    // SPAWN
    // =========================================================

    private void SpawnPrefab(
        GameObject prefab)
    {
        if (prefab == null)
        {
            return;
        }

        if (!PhotonNetwork.IsConnected)
        {
            Debug.LogWarning(
                "Photon is not connected."
            );

            return;
        }

        Transform spawnPoint =
            molotovSpawnPosition != null
                ? molotovSpawnPosition
                : transform;

        PhotonNetwork.Instantiate(
            prefab.name,
            spawnPoint.position,
            spawnPoint.rotation
        );
    }

    // =========================================================
    // SPAM TOGGLE
    // =========================================================

    private void TogglePrefabSpam(
        string prefabName)
    {
        if (!prefabSpamStates.ContainsKey(
            prefabName))
        {
            prefabSpamStates.Add(
                prefabName,
                false
            );
        }

        prefabSpamStates[prefabName] =
            !prefabSpamStates[prefabName];

        // Start the timer immediately when enabled.
        if (prefabSpamStates[prefabName])
        {
            prefabSpamTimers[prefabName] =
                0f;
        }
        else
        {
            prefabSpamTimers[prefabName] =
                0f;
        }
    }

    private void StopAllPrefabSpam()
    {
        List<string> keys =
            new List<string>(
                prefabSpamStates.Keys
            );

        foreach (string key in keys)
        {
            prefabSpamStates[key] =
                false;

            prefabSpamTimers[key] =
                0f;
        }
    }

    // =========================================================
    // 1 SECOND SPAWN TIMER
    // =========================================================

    private void UpdatePrefabSpamming()
    {
        if (!PhotonNetwork.IsConnected)
        {
            return;
        }

        for (int i = 0;
             i < photonPrefabs.Count;
             i++)
        {
            GameObject prefab =
                photonPrefabs[i];

            if (prefab == null)
            {
                continue;
            }

            string prefabName =
                prefab.name;

            if (!prefabSpamStates.ContainsKey(
                prefabName))
            {
                continue;
            }

            if (!prefabSpamStates[prefabName])
            {
                continue;
            }

            if (!prefabSpamTimers.ContainsKey(
                prefabName))
            {
                prefabSpamTimers[prefabName] =
                    0f;
            }

            prefabSpamTimers[prefabName] -=
                Time.deltaTime;

            if (prefabSpamTimers[prefabName] <= 0f)
            {
                SpawnPrefab(prefab);

                // Exactly one spawn every second.
                prefabSpamTimers[prefabName] =
                    0f;
            }
        }
    }

    // =========================================================
    // CAMERA PAGE
    // =========================================================

    private void DrawPOVPage()
    {
        if (Cameras == null ||
            Cameras.Count == 0)
        {
            GUILayout.Label(
                "No cameras assigned."
            );

            return;
        }

        foreach (GameObject cam in Cameras)
        {
            if (cam == null)
            {
                continue;
            }

            if (GUILayout.Button(
                cam.name))
            {
                if (CurrentCamera != null)
                {
                    CurrentCamera.SetActive(
                        false
                    );
                }

                cam.SetActive(true);
                CurrentCamera = cam;
            }
        }
    }

    // =========================================================
    // SOUND PAGE
    // =========================================================

    private void DrawSoundboardPage()
    {
        if (currentrecorder == null)
        {
            GUILayout.Label(
                "No Recorder assigned."
            );

            return;
        }

        if (GUILayout.Button(
            "Disable VoiceClip"))
        {
            currentrecorder.SourceType =
                Recorder.InputSourceType.Microphone;
        }

        if (clips == null)
        {
            return;
        }

        foreach (AudioClip clip in clips)
        {
            if (clip == null)
            {
                continue;
            }

            if (GUILayout.Button(
                clip.name))
            {
                currentrecorder.SourceType =
                    Recorder.InputSourceType.AudioClip;

                currentrecorder.AudioClip =
                    clip;
            }
        }
    }

    // =========================================================
    // UPDATE
    // =========================================================

    private void Update()
    {
        UpdateLeaderboard();

        UpdateNameMods();

        UpdateRainbow();

        UpdateStrobe();

        UpdatePrefabSpamming();
    }

    // =========================================================
    // NAME MODS UPDATE LOGIC
    // =========================================================

    private void UpdateNameMods()
    {
        // 1. Calculate continuous dynamic RGB spectrum
        float h = (Time.time * 0.5f) % 1f;
        rgbColor = Color.HSVToRGB(h, 1f, 1f);

        // 2. Dynamic RGB Name update
        if (isRgbNameActive && PhotonNetwork.IsConnected)
        {
            string hexColor = ColorUtility.ToHtmlStringRGB(rgbColor);
            PhotonVRManager.SetUsername($"<color=#{hexColor}>{userName}</color>");
        }

        // 3. Name Lag Logic
        if (NameLag && lagNames.Count > 0 && PhotonNetwork.IsConnected)
        {
            NameLagTimer += Time.deltaTime;
            if (NameLagTimer >= NameLagIn)
            {
                Lagstep++;
                if (Lagstep >= lagNames.Count)
                {
                    Lagstep = 0;
                }

                NameVar = lagNames[Lagstep];
                PhotonVRManager.SetUsername(NameVar);

                NameLagTimer = 0f;
            }
        }
    }

    // =========================================================
    // LEADERBOARD
    // =========================================================

    private void UpdateLeaderboard()
    {
        if (!PhotonNetwork.IsConnected ||
            PhotonNetwork.LocalPlayer == null)
        {
            return;
        }

        Photon.Realtime.Player[] players =
            PhotonNetwork.PlayerList;

        string[] usernames =
            new string[players.Length];

        for (int i = 0;
             i < players.Length;
             i++)
        {
            usernames[i] =
                players[i].NickName;
        }

        LeaderBoard =
            string.Join(
                "\n",
                usernames
            );
    }

    // =========================================================
    // RAINBOW
    // =========================================================

    private void UpdateRainbow()
    {
        if (!isRainbowOn)
        {
            return;
        }

        rainbowHue +=
            Time.deltaTime * 0.2f;

        if (rainbowHue > 1f)
        {
            rainbowHue -= 1f;
        }

        Color rainbowColor =
            Color.HSVToRGB(
                rainbowHue,
                1f,
                rainbowBrightness
            );

        PhotonVRManager.SetColour(
            rainbowColor
        );
    }

    // =========================================================
    // STROBE
    // =========================================================

    private void UpdateStrobe()
    {
        if (!isStrobeOn)
        {
            return;
        }

        strobeTimer +=
            Time.deltaTime *
            strobeSpeed *
            2f *
            Mathf.PI;

        strobeState =
            Mathf.Sin(strobeTimer) > 0f;

        Color colorToSet;

        if (strobeMode == 0)
        {
            rainbowHue +=
                Time.deltaTime * 0.5f;

            if (rainbowHue > 1f)
            {
                rainbowHue -= 1f;
            }

            Color rainbowColor =
                Color.HSVToRGB(
                    rainbowHue,
                    1f,
                    rainbowBrightness
                );

            colorToSet =
                strobeState
                    ? rainbowColor
                    : Color.black;
        }
        else
        {
            colorToSet =
                strobeState
                    ? Color.white
                    : Color.black;
        }

        PhotonVRManager.SetColour(
            colorToSet
        );
    }
}