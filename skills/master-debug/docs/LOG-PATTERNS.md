# Strategic Log Patterns for Debugging

Copy-paste these log patterns when asking users to add debugging logs.

## General Principles

1. **Use consistent prefix** - `[DEBUG]` or `[BUG-NAME]` for easy filtering
2. **Include context** - Function name, key variables, timestamps
3. **Log before AND after** - Capture state changes
4. **Structured data** - Use objects for complex data

---

## Function Entry/Exit

```ts
function myFunction(param1: string, param2: number) {
  console.log("[DEBUG] myFunction ENTRY:", { param1, param2, timestamp: Date.now() });

  // ... function body ...

  console.log("[DEBUG] myFunction EXIT:", { result, duration: Date.now() - startTime });
  return result;
}
```

## Async Operations

```ts
async function fetchData(id: string) {
  console.log("[DEBUG] fetchData START:", { id });

  try {
    const response = await api.get(`/data/${id}`);
    console.log("[DEBUG] fetchData SUCCESS:", {
      id,
      status: response.status,
      dataLength: response.data?.length
    });
    return response.data;
  } catch (error) {
    console.log("[DEBUG] fetchData ERROR:", {
      id,
      message: error.message,
      stack: error.stack,
      response: error.response?.data
    });
    throw error;
  }
}
```

## State Updates (React)

```tsx
function MyComponent() {
  const [state, setState] = useState(initialValue);

  const updateState = (newValue) => {
    console.log("[DEBUG] setState BEFORE:", {
      currentState: state,
      newValue,
      component: 'MyComponent'
    });

    setState(newValue);

    // Note: state won't be updated yet due to React batching
    console.log("[DEBUG] setState CALLED:", { newValue });
  };

  // Log on every render to track state changes
  useEffect(() => {
    console.log("[DEBUG] MyComponent RENDER:", { state });
  });
}
```

## useEffect Lifecycle

```tsx
useEffect(() => {
  console.log("[DEBUG] useEffect RUN:", {
    dependencies: { dep1, dep2 },
    timestamp: Date.now()
  });

  // Effect logic here

  return () => {
    console.log("[DEBUG] useEffect CLEANUP:", {
      dependencies: { dep1, dep2 },
      timestamp: Date.now()
    });
  };
}, [dep1, dep2]);
```

## API Calls

```ts
// Request interceptor
api.interceptors.request.use((config) => {
  console.log("[DEBUG] API REQUEST:", {
    method: config.method,
    url: config.url,
    data: config.data,
    timestamp: Date.now()
  });
  return config;
});

// Response interceptor
api.interceptors.response.use(
  (response) => {
    console.log("[DEBUG] API RESPONSE:", {
      url: response.config.url,
      status: response.status,
      dataPreview: JSON.stringify(response.data).slice(0, 200),
      timestamp: Date.now()
    });
    return response;
  },
  (error) => {
    console.log("[DEBUG] API ERROR:", {
      url: error.config?.url,
      status: error.response?.status,
      message: error.message,
      responseData: error.response?.data,
      timestamp: Date.now()
    });
    return Promise.reject(error);
  }
);
```

## Form Submission

```tsx
const handleSubmit = async (formData) => {
  console.log("[DEBUG] FORM SUBMIT START:", {
    formData,
    formState: form.formState,
    timestamp: Date.now()
  });

  try {
    const result = await submitAction(formData);
    console.log("[DEBUG] FORM SUBMIT SUCCESS:", {
      result,
      timestamp: Date.now()
    });
  } catch (error) {
    console.log("[DEBUG] FORM SUBMIT ERROR:", {
      error: error.message,
      formData,
      timestamp: Date.now()
    });
  }
};
```

## Event Handlers

```tsx
const handleClick = (event) => {
  console.log("[DEBUG] CLICK EVENT:", {
    target: event.target.tagName,
    targetId: event.target.id,
    currentTarget: event.currentTarget.tagName,
    timestamp: Date.now()
  });

  // Handler logic
};
```

## Server Actions (Next.js)

```ts
"use server";

export async function myServerAction(input: Input) {
  console.log("[DEBUG] SERVER ACTION START:", {
    action: "myServerAction",
    input,
    timestamp: new Date().toISOString()
  });

  try {
    // Action logic
    const result = await db.query(...);

    console.log("[DEBUG] SERVER ACTION SUCCESS:", {
      action: "myServerAction",
      resultCount: result.length,
      timestamp: new Date().toISOString()
    });

    return { success: true, data: result };
  } catch (error) {
    console.log("[DEBUG] SERVER ACTION ERROR:", {
      action: "myServerAction",
      error: error.message,
      stack: error.stack,
      timestamp: new Date().toISOString()
    });

    return { success: false, error: error.message };
  }
}
```

## Database Queries (Prisma)

```ts
async function getUser(id: string) {
  console.log("[DEBUG] DB QUERY START:", {
    operation: "findUnique",
    model: "User",
    where: { id }
  });

  const startTime = Date.now();
  const user = await prisma.user.findUnique({ where: { id } });

  console.log("[DEBUG] DB QUERY END:", {
    operation: "findUnique",
    model: "User",
    found: !!user,
    duration: Date.now() - startTime
  });

  return user;
}
```

## Conditional Logic

```ts
function processItem(item) {
  console.log("[DEBUG] processItem INPUT:", { item });

  if (item.type === "A") {
    console.log("[DEBUG] processItem BRANCH: type A");
    // Process type A
  } else if (item.type === "B") {
    console.log("[DEBUG] processItem BRANCH: type B");
    // Process type B
  } else {
    console.log("[DEBUG] processItem BRANCH: unknown type", { type: item.type });
  }
}
```

## Race Condition Detection

```ts
let operationId = 0;

async function suspectedRaceCondition() {
  const currentOp = ++operationId;
  console.log("[DEBUG] OPERATION START:", { operationId: currentOp, timestamp: Date.now() });

  await someAsyncWork();

  console.log("[DEBUG] OPERATION MIDDLE:", { operationId: currentOp, timestamp: Date.now() });

  await moreAsyncWork();

  console.log("[DEBUG] OPERATION END:", { operationId: currentOp, timestamp: Date.now() });
  // If operationIds appear out of order, you have a race condition
}
```

---

## Log Analysis Tips

### Filter logs in browser console:

```js
// Show only DEBUG logs
console.log messages containing "[DEBUG]"

// Filter specific component
console.log messages containing "[DEBUG] MyComponent"
```

### Export logs to file:

```js
// In browser console, right-click > Save as...
// Or use:
copy(console.log.toString())
```

### What to look for:

1. **Unexpected order** - Operations happening in wrong sequence
2. **Missing logs** - Code path not executed
3. **Duplicate logs** - Function called multiple times
4. **Wrong values** - State or props not as expected
5. **Timing gaps** - Long delays between operations
6. **Error patterns** - Same error repeating
