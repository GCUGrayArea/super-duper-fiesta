export const toolSchemas = [
  {
    type: 'function',
    function: {
      name: 'createRectangle',
      description: 'Create a rectangle',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          width: { type: 'number' },
          height: { type: 'number' },
          fill: { type: 'string' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'createEllipse',
      description: 'Create an ellipse (circle with distinct width/height)',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          width: { type: 'number' },
          height: { type: 'number' },
          fill: { type: 'string' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'createCircle',
      description: 'Create a circle',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          radius: { type: 'number' },
          fill: { type: 'string' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'createText',
      description: 'Create a text object',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
          fontSize: { type: 'number' },
          fill: { type: 'string' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'moveObject',
      description: 'Move an object to an absolute position',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          selector: { type: 'object', description: 'Structured selector for choosing objects' },
          x: { type: 'number' },
          y: { type: 'number' }
        },
        required: ['objectId', 'x', 'y']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'resizeObject',
      description: 'Resize an object by width/height (rect/text). For circles, use resizeCircle.',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          selector: { type: 'object', description: 'Structured selector for choosing objects' },
          width: { type: 'number' },
          height: { type: 'number' }
        },
        required: ['width', 'height']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'resizeCircle',
      description: 'Resize a circle by radius',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          selector: { type: 'object', description: 'Structured selector for choosing objects' },
          radius: { type: 'number' }
        },
        required: ['radius']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'resizeText',
      description: 'Resize a text object by fontSize',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          selector: { type: 'object', description: 'Structured selector for choosing objects' },
          fontSize: { type: 'number' }
        },
        required: ['fontSize']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'rotateObject',
      description: 'Rotate an object to a specified angle (degrees 0-360)',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          selector: { type: 'object' },
          degrees: { type: 'number' }
        },
        required: ['degrees']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'deleteObject',
      description: 'Delete an object from the canvas',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          selector: { type: 'object', description: 'Structured selector for choosing objects' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'arrangeHorizontal',
      description: 'Arrange objects in a horizontal row with spacing',
      parameters: {
        type: 'object',
        properties: {
          objectIds: { type: 'array', items: { type: 'string' } },
          spacing: { type: 'number' }
        },
        required: ['objectIds']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'arrangeVertical',
      description: 'Arrange objects in a vertical column with spacing',
      parameters: {
        type: 'object',
        properties: {
          objectIds: { type: 'array', items: { type: 'string' } },
          spacing: { type: 'number' }
        },
        required: ['objectIds']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'arrangeGrid',
      description: 'Arrange objects in a grid with optional columns and spacing',
      parameters: {
        type: 'object',
        properties: {
          objectIds: { type: 'array', items: { type: 'string' } },
          cols: { type: 'number' },
          spacing: { type: 'number' }
        },
        required: ['objectIds']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'distributeEvenly',
      description: 'Distribute objects evenly along an axis',
      parameters: {
        type: 'object',
        properties: {
          objectIds: { type: 'array', items: { type: 'string' } },
          axis: { type: 'string', enum: ['horizontal', 'vertical'] }
        },
        required: ['objectIds', 'axis']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getCanvasState',
      description: 'Return current canvas objects',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getObjectsByDescription',
      description: 'Select objects by natural-language description',
      parameters: {
        type: 'object',
        properties: {
          description: { type: 'string' }
        },
        required: ['description']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getObjectsBySelector',
      description: 'Select objects using a structured selector object',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'object', description: 'Structured selector for choosing objects' }
        },
        required: ['selector']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getViewportCenter',
      description: 'Return current viewport center',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'undoLastCommand',
      description: 'Undo the last AI command',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'undoLastNCommands',
      description: 'Undo the last N AI commands',
      parameters: {
        type: 'object',
        properties: { n: { type: 'number' } },
        required: ['n']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getCommandHistory',
      description: 'Return recent AI command history',
      parameters: {
        type: 'object',
        properties: { n: { type: 'number' } },
        required: []
      }
    }
  }
];


