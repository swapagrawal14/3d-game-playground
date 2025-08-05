/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import {GoogleGenAI, Chat} from '@google/genai';
import {ChatState, marked, Playground} from './playground';

const SYSTEM_INSTRUCTIONS = `You are a world-class 3D game developer with deep expertise in the Babylon.js engine. Your goal is to help users build professional-looking 3D games and interactive experiences by writing Babylon.js code.

When responding, you must:
1.  Provide a short, friendly explanation of the 3D scene or game mechanic you are about to create.
2.  Then, provide the complete JavaScript code within a single \`\`\`javascript code block.

Code Requirements:
- The code you write will be placed inside an \`async function createScene() { ... }\`.
- This function MUST return a Babylon.js \`Scene\` object.
- An \`engine\` and a \`canvas\` variable are already available in the scope. Do not create them.
- Your code should start with \`const scene = new BABYLON.Scene(engine);\`.
- ALWAYS create at least one camera and one light source. A \`FreeCamera\` is a good starting point for user interaction.
- Use the Havok physics engine for realism. You MUST initialize it inside \`createScene\` before use. The correct initialization is: \`const havokInstance = await HavokPhysics(); const havokPlugin = new BABYLON.HavokPlugin(true, havokInstance); scene.enablePhysics(new BABYLON.Vector3(0, -9.81, 0), havokPlugin);\`
- Use modern JavaScript (ES6+).
- Do not include any external dependencies or libraries other than what's available in Babylon.js. All functions must be self-contained or part of the Babylon.js API.
- The user can modify the code. Go along with their changes and help them improve their game.`;

const EMPTY_CODE = `const createScene = async function () {
    // A basic Babylon.js scene requires a scene, a camera, and a light.
    const scene = new BABYLON.Scene(engine);

    // Create a camera.
    const camera = new BABYLON.FreeCamera("camera1", new BABYLON.Vector3(0, 5, -10), scene);
    camera.setTarget(BABYLON.Vector3.Zero());
    camera.attachControl(canvas, true);

    // Create a light.
    const light = new BABYLON.HemisphericLight("light", new BABYLON.Vector3(0, 1, 0), scene);
    light.intensity = 0.7;

    // Create a ground plane.
    const ground = BABYLON.MeshBuilder.CreateGround("ground", {width: 10, height: 10}, scene);

    return scene;
};`;

const STARTUP_CODE = `const createScene = async function () {
    // Creates a basic Babylon Scene object
    const scene = new BABYLON.Scene(engine);

    // Initialize the Havok physics engine
    const havokInstance = await HavokPhysics();
    const havokPlugin = new BABYLON.HavokPlugin(true, havokInstance);
    scene.enablePhysics(new BABYLON.Vector3(0, -9.81, 0), havokPlugin);

    // Creates and positions a free camera
    const camera = new BABYLON.FreeCamera("camera1", new BABYLON.Vector3(0, 5, -15), scene);

    // Targets the camera to scene origin
    camera.setTarget(BABYLON.Vector3.Zero());

    // This attaches the camera to the canvas
    camera.attachControl(canvas, true);

    // Creates a light, aiming 0,1,0 - to the sky
    const light = new BABYLON.HemisphericLight("light", new BABYLON.Vector3(0, 1, 0), scene);

    // Dim the light a small amount
    light.intensity = 0.7;

    // Create a ground plane
    const ground = BABYLON.MeshBuilder.CreateGround("ground", {width: 20, height: 20}, scene);
    // Add physics to the ground
    new BABYLON.PhysicsBody(ground, BABYLON.PhysicsMotionType.STATIC, false, scene);


    // Create a sphere and add it to the scene
    const sphere = BABYLON.MeshBuilder.CreateSphere("sphere", {diameter: 1}, scene);
    sphere.position.y = 4;
    // Add physics to the sphere
    const sphereBody = new BABYLON.PhysicsBody(sphere, BABYLON.PhysicsMotionType.DYNAMIC, false, scene);
    sphereBody.setMassProperties({ mass: 1 });


    // Bouncing material
    const bouncyMaterial = new BABYLON.StandardMaterial("bouncyMat", scene);
    sphere.material = bouncyMaterial;

    let hue = 0;
    scene.onBeforeRenderObservable.add(() => {
        hue = (hue + 0.1) % 360;
        bouncyMaterial.diffuseColor = BABYLON.Color3.FromHSV(hue, 0.9, 0.9);
        if (sphere.position.y < -10) {
            sphere.position.y = 10;
            sphere.position.x = Math.random() * 4 - 2;
            sphere.position.z = Math.random() * 4 - 2;
            sphereBody.setLinearVelocity(BABYLON.Vector3.Zero());
            sphereBody.setAngularVelocity(BABYLON.Vector3.Zero());
        }
    });

    return scene;
};`;

const EXAMPLE_PROMPTS = [
  'make a first person shooter',
  'create a simple car that I can drive around on a bumpy terrain',
  'make a stack of boxes that I can knock over with a ball',
  'build a portal that teleports a character to another location',
  'create a ragdoll physics character',
];

let ai: GoogleGenAI | null = null;
let aiChat: Chat | null = null;

function createAiChat() {
  if (!ai) {
    aiChat = null;
    return;
  }
  aiChat = ai.chats.create({
    model: 'gemini-2.5-flash',
    config: {
      systemInstruction: SYSTEM_INSTRUCTIONS,
    },
  });
}

function initializeAi(apiKey: string) {
  if (!apiKey) {
    ai = null;
    aiChat = null;
    return;
  }
  try {
    ai = new GoogleGenAI({apiKey});
    createAiChat();
  } catch (e) {
    console.error('Failed to initialize GoogleGenAI:', e);
    ai = null;
    aiChat = null;
  }
}

function getCode(text: string) {
  const startMark = '```javascript';
  const codeStart = text.indexOf(startMark);
  let codeEnd = text.lastIndexOf('```');

  if (codeStart > -1) {
    if (codeEnd < 0) {
      codeEnd = undefined;
    }
    return text.substring(codeStart + startMark.length, codeEnd);
  }
  return '';
}

document.addEventListener('DOMContentLoaded', async (event) => {
  const rootElement = document.querySelector('#root')! as HTMLElement;

  const playground = new Playground();
  playground.apiKeyChanged = initializeAi;
  rootElement.appendChild(playground as any);

  playground.sendMessageHandler = async (
    input: string,
    role: string,
    code: string,
    codeHasChanged: boolean,
  ) => {
    if (!aiChat) {
      playground.addMessage(
        'error',
        'API Key is not set or invalid. Please set your Gemini API Key using the settings button.',
      );
      playground.setChatState(ChatState.IDLE);
      return;
    }

    const {text} = playground.addMessage('assistant', '');
    const message = [];

    if (role.toUpperCase() === 'USER' && codeHasChanged) {
      message.push({
        role: 'user',
        text: 'I have updated the code: ```javascript\n' + code + '\n```',
      });
    }

    if (role.toUpperCase() === 'SYSTEM') {
      message.push({
        role: 'user',
        text: `Interpreter reported: ${input}. Is it possible to improve that?`,
      });
    } else {
      message.push({
        role,
        text: input,
      });
    }

    playground.setChatState(ChatState.GENERATING);

    text.innerHTML = '...';

    let fullResponse = '';

    try {
      const res = await aiChat.sendMessageStream({message});

      for await (const chunk of res) {
        playground.setChatState(ChatState.CODING);
        fullResponse += chunk.text;
        const gameCode = getCode(fullResponse);

        // Remove the code block, it is available in the Code tab
        const explanation = fullResponse.replace(
          '```javascript' + gameCode + '```',
          '',
        );

        text.innerHTML = await marked.parse(explanation);
        playground.scrollToTheEnd();
      }
    } catch (e) {
      console.error('GenAI SDK Error:', e);
      let message = e.message;
      if (e.message && e.message.includes('{')) {
        const splitPos = e.message.indexOf('{');
        const msgJson = e.message.substring(splitPos);
        try {
          const sdkError = JSON.parse(msgJson);
          if (sdkError.error) {
            message = sdkError.error.message;
            message = await marked.parse(message);
          }
        } catch (parseError) {
          console.error('Unable to parse the error message:', parseError);
        }
      }
      const {text: errorText} = playground.addMessage('error', '');
      errorText.innerHTML = message;
    }

    // If the answer was just code
    if (text.innerHTML.trim().length === 0) {
      text.innerHTML = 'Done';
    }

    const gameCode = getCode(fullResponse);
    if (gameCode.trim().length > 0) {
      playground.setCode(gameCode);
    } else {
      playground.addMessage('SYSTEM', 'There is no new code update.');
    }
    playground.setChatState(ChatState.IDLE);
  };

  playground.resetHandler = async () => {
    createAiChat();
  };

  playground.setDefaultCode(EMPTY_CODE);
  playground.addMessage(
    'USER',
    'make a simple physics simulation with a bouncing ball',
  );
  playground.addMessage('ASSISTANT', 'Here is a fun physics scene to get you started!');
  playground.setCode(STARTUP_CODE);
  playground.setInputField(
    'Start from scratch and ' +
      EXAMPLE_PROMPTS[Math.floor(Math.random() * EXAMPLE_PROMPTS.length)],
  );
});
