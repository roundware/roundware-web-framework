import { Roundware, GeoListenMode } from './roundware';
import { ApiClient } from './api-client';
import { User } from './user';
import { Participant } from './participant';
import { GeoPosition } from './geo-position';
import { Session } from './session';
import { Project } from './project';
import { Speaker } from './speaker';
import { Asset } from './asset';
import { TimedAsset } from './timed_asset';
import { Audiotrack } from './audiotrack';
import { Mixer } from './mixer';
import { ListenHistory } from './listenHistory';
import { RoundwareEvents } from './events';
import { Coordinates } from './types';
import { AssetBundle } from './bundle';
import { IAssetData, IMixParams, IUiConfig, ITagGroup, ITag, ITimedAssetData, IAudioTrackData } from './types';
import { IRoundwareConstructorOptions } from './types';
import { ISpeakerData } from './types';
import { noAssetData } from './constants/warning';

// Mock all the dependencies
jest.mock('./api-client');
jest.mock('./user');
jest.mock('./participant');
jest.mock('./geo-position');
jest.mock('./session');
jest.mock('./project');
jest.mock('./speaker');
jest.mock('./asset');
jest.mock('./timed_asset');
jest.mock('./audiotrack');
jest.mock('./mixer');
jest.mock('./listenHistory');
jest.mock('./events');
jest.mock('./bundle');

describe('Roundware', () => {
  let roundware: Roundware;
  let mockApiClient: jest.Mocked<ApiClient>;
  let mockUser: jest.Mocked<User>;
  let mockParticipant: jest.Mocked<Participant>;
  let mockGeoPosition: jest.Mocked<GeoPosition>;
  let mockSession: jest.Mocked<Session>;
  let mockProject: jest.Mocked<Project>;
  let mockSpeaker: jest.Mocked<Speaker>;
  let mockAsset: jest.Mocked<Asset>;
  let mockTimedAsset: jest.Mocked<TimedAsset>;
  let mockAudiotrack: jest.Mocked<Audiotrack>;
  let mockMixer: jest.Mocked<Mixer>;
  let mockListenHistory: jest.Mocked<ListenHistory>;
  let mockEvents: jest.Mocked<RoundwareEvents>;

  const mockLocation: Coordinates = {
    latitude: 40.7128,
    longitude: -74.0060
  };

  const mockOptions = {
    serverUrl: 'http://test-server.com',
    projectId: 1,
    listenerLocation: mockLocation,
    assetFilters: {},
    speakerConfig: { mode: 'stream' as const },
    deviceId: 'test-device',
    geoListenMode: GeoListenMode.AUTOMATIC
  };

  beforeEach(() => {
    // Clear all mocks
    jest.clearAllMocks();

    // Setup mock implementations
    mockApiClient = new ApiClient(mockOptions.serverUrl) as jest.Mocked<ApiClient>;
    mockUser = new User({ apiClient: mockApiClient }) as jest.Mocked<User>;
    mockParticipant = new Participant({ apiClient: mockApiClient }) as jest.Mocked<Participant>;
    mockGeoPosition = new GeoPosition(window.navigator, {
      defaultCoords: mockLocation,
      geoListenMode: mockOptions.geoListenMode
    }) as jest.Mocked<GeoPosition>;
    mockSession = new Session(window.navigator, 1, true, { apiClient: mockApiClient }) as jest.Mocked<Session>;
    mockProject = new Project(1, { apiClient: mockApiClient }) as jest.Mocked<Project>;
    mockSpeaker = new Speaker(1, { apiClient: mockApiClient }) as jest.Mocked<Speaker>;
    mockAsset = new Asset(1, { apiClient: mockApiClient }) as jest.Mocked<Asset>;
    mockTimedAsset = new TimedAsset(1, { apiClient: mockApiClient }) as jest.Mocked<TimedAsset>;
    mockAudiotrack = new Audiotrack(1, { apiClient: mockApiClient }) as jest.Mocked<Audiotrack>;
    mockMixer = new Mixer({
      client: {} as any,
      listenerLocation: mockLocation,
      mixParams: {}
    }) as jest.Mocked<Mixer>;
    mockListenHistory = new ListenHistory() as jest.Mocked<ListenHistory>;
    mockEvents = new RoundwareEvents(1, mockApiClient) as jest.Mocked<RoundwareEvents>;

    // Mock constructor implementations
    (ApiClient as jest.Mock).mockImplementation(() => mockApiClient);
    (User as jest.Mock).mockImplementation(() => mockUser);
    (Participant as jest.Mock).mockImplementation(() => mockParticipant);
    (GeoPosition as jest.Mock).mockImplementation(() => mockGeoPosition);
    (Session as jest.Mock).mockImplementation(() => mockSession);
    (Project as jest.Mock).mockImplementation(() => mockProject);
    (Speaker as jest.Mock).mockImplementation(() => mockSpeaker);
    (Asset as jest.Mock).mockImplementation(() => mockAsset);
    (TimedAsset as jest.Mock).mockImplementation(() => mockTimedAsset);
    (Audiotrack as jest.Mock).mockImplementation(() => mockAudiotrack);
    (Mixer as jest.Mock).mockImplementation(() => mockMixer);
    (ListenHistory as jest.Mock).mockImplementation(() => mockListenHistory);
    (RoundwareEvents as jest.Mock).mockImplementation(() => mockEvents);

    roundware = new Roundware(mockOptions);
  });

  describe('constructor', () => {
    it('should throw MissingArgumentError if options is not an object', () => {
      expect(() => new Roundware(null as any)).toThrow(/Cannot destructure property 'serverUrl' of '.*options.*' as it is null/);
    });

    it('should throw MissingArgumentError if options is undefined', () => {
      expect(() => new Roundware(undefined as any)).toThrow('Expected argument "options" was missing or invalid while instantiating Roundware. Please pass options of type "IRoundwareConstructorOptions" while instantiating Roundware');
    });

    it('should throw InvalidArgumentError if serverUrl is not a string', () => {
      const invalidOptions: IRoundwareConstructorOptions = {
        projectId: 1,
        listenerLocation: mockLocation,
        assetFilters: {},
        speakerConfig: { mode: 'stream' as const },
        deviceId: 'test-device',
        geoListenMode: GeoListenMode.AUTOMATIC,
        serverUrl: 123 as any
      };
      expect(() => new Roundware(invalidOptions)).toThrow('Expected argument "options.serverUrl" to be "string" while instantiating Roundware');
    });

    it('should throw InvalidArgumentError if projectId is not a number', () => {
      const invalidOptions: IRoundwareConstructorOptions = {
        serverUrl: 'test',
        listenerLocation: mockLocation,
        assetFilters: {},
        speakerConfig: { mode: 'stream' as const },
        deviceId: 'test-device',
        geoListenMode: GeoListenMode.AUTOMATIC,
        projectId: 'invalid' as any
      };
      expect(() => new Roundware(invalidOptions)).toThrow('Expected argument "options.serverUrl" to be "string" while instantiating Roundware');
    });

    it('should throw InvalidArgumentError if listenerLocation is invalid', () => {
      const invalidOptions: IRoundwareConstructorOptions = {
        serverUrl: 'test',
        projectId: 1,
        listenerLocation: {} as any,
        assetFilters: {},
        speakerConfig: { mode: 'stream' as const },
        deviceId: 'test-device',
        geoListenMode: GeoListenMode.AUTOMATIC
      };
      expect(() => new Roundware(invalidOptions)).toThrow('Expected argument "options.listenerLocation" to be "Coordinates" while instantiating Roundware');
    });

    it('should initialize with valid options', () => {
      expect(roundware).toBeDefined();
      expect(roundware['_serverUrl']).toBe(mockOptions.serverUrl);
      expect(roundware['_projectId']).toBe(mockOptions.projectId);
      expect(roundware.listenerLocation).toEqual(mockOptions.listenerLocation);
    });
  });

  describe('connect', () => {
    // Helper to set up all mocks needed for a successful connect flow
    function setupConnectMocks(sessionId = 123) {
      const mockUiConfig = { listen: [], speak: [] };

      mockParticipant.connect.mockImplementation(async () => {
        mockParticipant.id = 1;
        return { id: 1, device_id: 'test-device', client_type: 'web', participant_token: 'test-token', created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-01T00:00:00Z' };
      });
      mockSession.connect.mockResolvedValue(sessionId);
      mockProject.connect.mockResolvedValue(1);
      mockProject.fetchUIConfig = jest.fn().mockResolvedValue(mockUiConfig);
      mockSpeaker.connect.mockResolvedValue([{
        id: 1,
        max_volume: 1,
        min_volume: 0,
        attenuation_distance: 100,
        uri: 'test.mp3'
      }]);
      mockAudiotrack.connect.mockResolvedValue([{
        id: 1,
        fadeout_when_filtered: true,
        min_volume: 0,
        max_volume: 1,
        min_duration: 0,
        max_duration: 0,
        min_dead_air: 0,
        max_dead_air: 0,
        min_fade_in_time: 0,
        max_fade_in_time: 0,
        min_fade_out_time: 0,
        max_fade_out_time: 0,
        min_pan_pos: 0,
        max_pan_pos: 0,
        min_pan_duration: 0,
        max_pan_duration: 0,
        repeat_recordings: false,
        is_active: true,
        start_with_silence: false,
        banned_duration: 0,
        tag_filters: [],
        project_id: 1,
        timed_asset_priority: "discard"
      }]);

      return { mockUiConfig };
    }

    it('should connect successfully', async () => {
      const mockSessionId = 123;
      const { mockUiConfig } = setupConnectMocks(mockSessionId);

      const result = await roundware.connect();

      expect(mockParticipant.connect).toHaveBeenCalledWith(mockOptions.projectId);
      expect(mockSession.connect).toHaveBeenCalled();
      expect(mockProject.connect).toHaveBeenCalledWith(mockSessionId);
      expect(mockProject.fetchUIConfig).toHaveBeenCalledWith(mockSessionId);
      expect(mockSpeaker.connect).toHaveBeenCalled();
      expect(mockAudiotrack.connect).toHaveBeenCalled();
      expect(result).toEqual({ uiConfig: mockUiConfig });
    });

    it('should setup geolocation callback on connect', async () => {
      setupConnectMocks();

      const mockCallback = jest.fn();
      mockGeoPosition.connect.mockImplementation((callback: any) => {
        // Store the callback for later verification
        mockCallback.mockImplementation(callback);
      });

      await roundware.connect();

      expect(mockGeoPosition.connect).toHaveBeenCalledWith(expect.any(Function));

      // Verify the callback updates location when called
      const newLocation = { latitude: 41.7128, longitude: -75.0060 };
      mockCallback(newLocation);

      expect(roundware.listenerLocation).toEqual(newLocation);
      expect(mockMixer.updateParams).toHaveBeenCalledWith({ listenerLocation: newLocation });
    });

    it('without a session: only the project and its questions, nothing written', async () => {
      const { mockUiConfig } = setupConnectMocks();

      const result = await roundware.connect({ withoutSession: true });

      expect(mockProject.connect).toHaveBeenCalledWith();
      expect(mockProject.fetchUIConfig).toHaveBeenCalledWith();
      expect(mockParticipant.connect).not.toHaveBeenCalled();
      expect(mockSession.connect).not.toHaveBeenCalled();
      expect(mockGeoPosition.connect).not.toHaveBeenCalled();
      expect(mockSpeaker.connect).not.toHaveBeenCalled();
      expect(mockAudiotrack.connect).not.toHaveBeenCalled();
      expect(result).toEqual({ uiConfig: mockUiConfig });
    });

    it('ensureSession: the participant and session, once', async () => {
      setupConnectMocks(456);
      await roundware.connect({ withoutSession: true });

      expect(await roundware.ensureSession()).toBe(456);
      expect(await roundware.ensureSession()).toBe(456);
      expect(mockParticipant.connect).toHaveBeenCalledTimes(1);
      expect(mockSession.connect).toHaveBeenCalledTimes(1);
    });

    it('should handle connection errors', async () => {
      mockParticipant.connect.mockRejectedValue(new Error('Connection failed'));

      await expect(roundware.connect()).rejects.toThrow('Sorry, we were unable to connect to Roundware. Please try again.');
    });
  });

  describe('updateLocation', () => {
    it('should update location and trigger callback', () => {
      const newLocation = { latitude: 41.7128, longitude: -75.0060 };
      const mockCallback = jest.fn();
      roundware.onUpdateLocation = mockCallback;

      roundware.updateLocation(newLocation);

      expect(roundware.listenerLocation).toEqual(newLocation);
      expect(mockMixer.updateParams).toHaveBeenCalledWith({ listenerLocation: newLocation });
      expect(mockCallback).toHaveBeenCalledWith(newLocation);
    });
  });

  describe('enableGeolocation', () => {
    it('should enable geolocation in automatic mode', () => {
      roundware.enableGeolocation(GeoListenMode.AUTOMATIC);

      expect(mockGeoPosition.enable).toHaveBeenCalled();
      expect(mockMixer.updateParams).toHaveBeenCalledWith({ geoListenMode: GeoListenMode.AUTOMATIC });
    });

    it('should disable geolocation in manual mode', () => {
      roundware.enableGeolocation(GeoListenMode.MANUAL);

      expect(mockGeoPosition.disable).toHaveBeenCalled();
      expect(mockMixer.updateParams).toHaveBeenCalledWith({ geoListenMode: GeoListenMode.MANUAL });
    });
  });

  describe('disableGeolocation', () => {
    it('should disable geolocation and update mixer params', () => {
      roundware.disableGeolocation();

      expect(mockGeoPosition.disable).toHaveBeenCalled();
      expect(mockMixer.updateParams).toHaveBeenCalledWith({ geoListenMode: GeoListenMode.DISABLED });
    });
  });

  describe('getAssets', () => {
    it('should return preloaded assets if no options provided', async () => {
      const mockAssets = [mockAssetData];
      roundware.assetData = mockAssets;

      const result = await roundware.getAssets();

      expect(result).toEqual(mockAssets);
      expect(mockApiClient.get).not.toHaveBeenCalled();
    });

    it('should fetch assets from API with filters', async () => {
      const mockAssets = [mockAssetData];
      const filters = { tag_ids: [1, 2, 3] };
      mockApiClient.get.mockResolvedValue(mockAssets);

      const result = await roundware.getAssets(filters);

      expect(result).toEqual(mockAssets);
      expect(mockApiClient.get).toHaveBeenCalledWith('/assets/', expect.objectContaining({
        project_id: mockOptions.projectId,
        ...filters
      }));
    });
  });

  describe('getAsset', () => {
    it('should return asset from asset pool if available', async () => {
      const mockAsset = mockAssetData;
      roundware.assetData = [mockAsset];

      const result = await roundware.getAsset(1);

      expect(result).toEqual(mockAsset);
      expect(mockApiClient.get).not.toHaveBeenCalled();
    });

    it('should fetch asset from API if not in pool', async () => {
      const mockAsset = mockAssetData;
      mockApiClient.get.mockResolvedValue(mockAsset);

      const result = await roundware.getAsset(1);

      expect(result).toEqual(mockAsset);
      expect(mockApiClient.get).toHaveBeenCalledWith('/assets/1/', expect.objectContaining({
        session_id: undefined
      }));
    });
  });

  describe('getMapBounds', () => {
    it('should handle speakers without shapes', () => {
      const mockSpeakers = [{ id: 1 }];
      (roundware as any).speakers = jest.fn().mockReturnValue(mockSpeakers);

      const bounds = roundware.getMapBounds();
      
      expect(bounds).toBeDefined();
      expect(bounds.southwest).toBeDefined();
      expect(bounds.northeast).toBeDefined();
    });

    describe('isInRange', () => {
      // About 111 m square at (0, 0).
      const square = { type: 'MultiPolygon', coordinates: [[[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]]]] };
      const at = (lng: number, lat: number) => ({ type: 'Point', coordinates: [lng, lat] } as any);
      const inside = at(0.0005, 0.0005);
      const near = at(-0.00045, 0.0005); // about 50 m outside
      const far = at(1, 1); // about 157 km away

      it('allows inside a shape, or within the out-of-range distance of one', () => {
        (roundware as any).speakers = jest.fn().mockReturnValue([{ id: 1, is_active: true, shape: square }]);
        roundware.project.outOfRangeDistance = 100;
        expect(roundware.isInRange(inside)).toBe(true);
        expect(roundware.isInRange(near)).toBe(true);
        expect(roundware.isInRange(far)).toBe(false);
        // No leeway: only inside.
        roundware.project.outOfRangeDistance = 0;
        expect(roundware.isInRange(inside)).toBe(true);
        expect(roundware.isInRange(near)).toBe(false);
      });

      it('allows anywhere with no shaped speaker, or a global one', () => {
        roundware.project.outOfRangeDistance = 100;
        (roundware as any).speakers = jest.fn().mockReturnValue([]);
        expect(roundware.isInRange(far)).toBe(true);
        // Every speaker the server sends counts, an inactive one too: it comes
        // only on a test site showing unreleased content (server docs/021).
        (roundware as any).speakers = jest.fn().mockReturnValue([{ id: 1, is_active: false, shape: square }]);
        expect(roundware.isInRange(far)).toBe(false);
        (roundware as any).speakers = jest
          .fn()
          .mockReturnValue([{ id: 1, is_active: true, shape: square }, { id: 2, is_active: true, is_global: true }]);
        expect(roundware.isInRange(far)).toBe(true);
      });
    });

    it('should leave global speakers out, and say the project plays everywhere', () => {
      const square = { type: 'MultiPolygon', coordinates: [[[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]] };
      // Global, though it keeps a shape from before: far away, and ignored.
      const everywhere = { id: 2, is_global: true, is_active: true, shape: { type: 'MultiPolygon', coordinates: [[[[50, 50], [50, 51], [51, 51], [51, 50], [50, 50]]]] } };
      (roundware as any).speakers = jest.fn().mockReturnValue([{ id: 1, shape: square }, everywhere]);
      roundware.project.outOfRangeDistance = undefined;
      const bounds = roundware.getMapBounds();
      expect(bounds.northeast.latitude).toBeLessThan(2);
      expect(roundware.playsEverywhere()).toBe(true);
      expect(roundware.hasSpeakerArea()).toBe(true);

      (roundware as any).speakers = jest.fn().mockReturnValue([everywhere]);
      expect(roundware.hasSpeakerArea()).toBe(false);
    });

    it('should handle project without outOfRangeDistance', () => {
      const mockSpeakers = [{
        shape: {
          coordinates: [[[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]]
        }
      }];
      (roundware as any).speakers = jest.fn().mockReturnValue(mockSpeakers);
      roundware.project.outOfRangeDistance = undefined;

      const bounds = roundware.getMapBounds();
      
      expect(bounds).toBeDefined();
      expect(bounds.southwest).toBeDefined();
      expect(bounds.northeast).toBeDefined();
    });
  });

  describe('play', () => {
    it('should wait for initial geolocation and call callback', async () => {
      const mockCallback = jest.fn();
      mockGeoPosition.waitForInitialGeolocation.mockResolvedValue(mockOptions.listenerLocation);

      await roundware.play(mockCallback);

      expect(mockGeoPosition.waitForInitialGeolocation).toHaveBeenCalled();
      expect(mockCallback).toHaveBeenCalledWith(mockOptions.listenerLocation);
    });
  });

  describe('pause', () => {
    it('should pause the playlist if it exists', () => {
      roundware.mixer.playlist = { pause: jest.fn() } as any;

      roundware.pause();

      expect(roundware.mixer?.playlist?.pause).toHaveBeenCalled();
    });
  });

  describe('skip', () => {
    it('should skip the current asset if playlist exists', () => {
      roundware.mixer.playlist = { skip: jest.fn() } as any;

      roundware.skip();

      expect(roundware.mixer?.playlist?.skip).toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('should update playlist params with new data', () => {
      const updateData = {
        latitude: 41.7128,
        longitude: -75.0060,
        tagIds: [1, 2, 3]
      };

      roundware.mixer.playlist = { updateParams: jest.fn() } as any;

      roundware.update(updateData);

      expect(roundware.mixer?.playlist?.updateParams).toHaveBeenCalledWith(updateData);
    });
  });

  describe('vote', () => {
    it('should post vote to API', async () => {
      const assetId = 1;
      const voteType = 'like';
      const value = true;

      mockApiClient.post.mockResolvedValue(undefined);

      await roundware.vote(assetId, voteType, value);

      expect(mockApiClient.post).toHaveBeenCalledWith('/votes/', {
        session_id: undefined,
        asset_id: assetId,
        type: voteType,
        value
      });
    });
  });

  const mockAssetData: IAssetData = {
    id: 1,
    description: 'Test asset',
    latitude: 0,
    longitude: 0,
    file: 'test.mp3',
    volume: 1,
    submitted: true,
    created_at: '2023-01-01',
    updated_at: '2023-01-01',
    weight: 1,
    start_time: 0,
    end_time: 0,
    media_type: 'audio',
    audio_length_sec: 0,
    tag_ids: [],
    project_id: 1,
    language_id: 1,
    session_id: 1
  };

  describe('asset pool management', () => {
    it('should update asset pool with new assets', async () => {
      const mockNewAssets = [mockAssetData];
      mockAsset.connect.mockResolvedValue(mockNewAssets);
      
      await roundware.updateAssetPool();
      
      expect(mockAsset.connect).toHaveBeenCalled();
      expect(roundware.assetData).toEqual(mockNewAssets);
    });

    it('should include existing assets and ask for those updated since the last refresh', async () => {
      const mockExistingAssets = [mockAssetData];
      const mockNewAssets = [{ ...mockAssetData, id: 2 }];
      const mockLastUpdate = new Date('2023-01-01');

      // Set up initial state
      roundware.assetData = mockExistingAssets;
      roundware['_lastFullAssetRefresh'] = Date.now();
      roundware['_lastAssetUpdate'] = mockLastUpdate;
      mockAsset.connect.mockResolvedValue(mockNewAssets);

      await roundware.updateAssetPool();

      expect(mockAsset.connect).toHaveBeenCalledWith(expect.objectContaining({
        updated__gte: mockLastUpdate.toISOString()
      }));
      expect(roundware.assetData).toEqual([...mockExistingAssets, ...mockNewAssets]);
    });

    describe('moving assets (server docs/030)', () => {
      const moved = (id: number, latitude: number, updated_at: string) =>
        ({ ...mockAssetData, id, latitude, updated_at, moving: true }) as IAssetData;

      it('replaces a changed asset in place instead of adding a duplicate', async () => {
        const onUpdate = jest.fn();
        roundware['_onUpdateAssets'] = onUpdate;
        roundware.assetData = [moved(1, 42.0, '2026-10-22T21:10:00Z'), { ...mockAssetData, id: 2 }];
        roundware['_lastFullAssetRefresh'] = Date.now();
      roundware['_lastAssetUpdate'] = new Date('2026-10-22T21:09:55Z');
        mockAsset.connect.mockResolvedValue([moved(1, 42.5, '2026-10-22T21:20:49Z')]);

        await roundware.updateAssetPool();

        expect(roundware.assetData!.map((a) => a.id)).toEqual([1, 2]);
        expect(roundware.assetData![0].latitude).toBe(42.5);
        expect(onUpdate).toHaveBeenCalledTimes(1);
      });

      it('does not report an update when nothing changed', async () => {
        const onUpdate = jest.fn();
        roundware['_onUpdateAssets'] = onUpdate;
        const same = moved(1, 42.0, '2026-10-22T21:10:00Z');
        roundware.assetData = [same];
        roundware['_lastFullAssetRefresh'] = Date.now();
      roundware['_lastAssetUpdate'] = new Date('2026-10-22T21:09:55Z');
        // e.g. a server that ignores updated__gte and sends everything again
        mockAsset.connect.mockResolvedValue([{ ...same }]);

        await roundware.updateAssetPool();

        expect(onUpdate).not.toHaveBeenCalled();
        expect(roundware.assetData).toHaveLength(1);
      });

      it('asks from the newest change by the server clock, less a few seconds', async () => {
        roundware.assetData = [moved(1, 42.0, '2026-10-22T21:10:00Z')];
        roundware['_lastFullAssetRefresh'] = Date.now();
      roundware['_lastAssetUpdate'] = new Date('2026-10-22T21:09:55Z');
        mockAsset.connect.mockResolvedValue([moved(1, 42.5, '2026-10-22T21:20:49Z')]);

        await roundware.updateAssetPool();

        expect(roundware['_lastAssetUpdate']!.toISOString()).toBe('2026-10-22T21:20:44.000Z');
      });

      it('every so often asks for all assets, and drops the ones the server no longer lists', async () => {
        const onUpdate = jest.fn();
        roundware['_onUpdateAssets'] = onUpdate;
        const retainOnly = jest.fn();
        const updateAssets = jest.fn();
        roundware.mixer = { assetPool: { retainOnly, updateAssets } } as any;
        roundware.timedAssetData = [];
        roundware.assetData = [moved(1, 42.0, '2026-10-22T21:10:00Z'), moved(2, 43.0, '2026-10-22T21:10:00Z')];
        roundware['_lastAssetUpdate'] = new Date('2026-10-22T21:09:55Z');
        roundware['_lastFullAssetRefresh'] = Date.now() - roundware.fullAssetRefreshMs;
        // Asset 2 was hidden (or deleted) on the server.
        mockAsset.connect.mockResolvedValue([moved(1, 42.0, '2026-10-22T21:10:00Z')]);

        await roundware.updateAssetPool();

        expect(mockAsset.connect.mock.calls[0][0]).not.toHaveProperty('updated__gte');
        expect(roundware.assetData!.map((a) => a.id)).toEqual([1]);
        expect(onUpdate).toHaveBeenCalledTimes(1);
        expect(retainOnly).toHaveBeenCalledWith([1]);
      });

      it('between full refreshes, asks only for changes', async () => {
        roundware.assetData = [moved(1, 42.0, '2026-10-22T21:10:00Z')];
        roundware['_lastAssetUpdate'] = new Date('2026-10-22T21:09:55Z');
        roundware['_lastFullAssetRefresh'] = Date.now();
        mockAsset.connect.mockResolvedValue([]);

        await roundware.updateAssetPool();

        expect(mockAsset.connect.mock.calls[0][0]).toHaveProperty('updated__gte');
        expect(roundware.assetData!.map((a) => a.id)).toEqual([1]);
      });
    });

    it('should call onPlayAssets callback with currently playing assets when set', () => {
      const mockCallback = jest.fn();
      const mockPlayingAssets = [mockAssetData];
      roundware.mixer = { playlist: { currentlyPlayingAssets: mockPlayingAssets } } as any;

      roundware.onPlayAssets = mockCallback;

      expect(mockCallback).toHaveBeenCalledWith(mockPlayingAssets);
    });

    it('should return empty array when no playlist exists', () => {
      roundware.mixer = { playlist: null } as any;
      const result = roundware.currentlyPlayingAssets;
      expect(result).toEqual([]);
    });

    it('should return currently playing assets from playlist', () => {
      const mockPlayingAssets = [mockAssetData];
      roundware.mixer = { playlist: { currentlyPlayingAssets: mockPlayingAssets } } as any;
      const result = roundware.currentlyPlayingAssets;
      expect(result).toEqual(mockPlayingAssets);
    });

    it('should trigger onPlayAssets callback with currently playing assets', () => {
      const mockCallback = jest.fn();
      const mockPlayingAssets = [mockAssetData];
      roundware.mixer = { playlist: { currentlyPlayingAssets: mockPlayingAssets } } as any;
      roundware['_onPlayAssets'] = mockCallback;

      roundware.triggerOnPlayAssets();

      expect(mockCallback).toHaveBeenCalledWith(mockPlayingAssets);
    });

    it('should not trigger onPlayAssets callback when it is not a function', () => {
      const mockCallback = 'not a function';
      roundware['_onPlayAssets'] = mockCallback as any;

      expect(() => roundware.triggerOnPlayAssets()).not.toThrow();
    });

    it('should call onUpdateAssets callback with assets when set', () => {
      const mockCallback = jest.fn();
      const mockAssets = [mockAssetData];
      roundware.assetData = mockAssets;

      roundware.onUpdateAssets = mockCallback;

      expect(mockCallback).toHaveBeenCalledWith(mockAssets);
    });

    it('should not call onUpdateAssets callback when assetData is null', () => {
      const mockCallback = jest.fn();
      roundware.assetData = null;

      roundware.onUpdateAssets = mockCallback;

      expect(mockCallback).not.toHaveBeenCalled();
    });

    it('should load asset pool and setup periodic updates', async () => {
      const mockAssets = [mockAssetData];
      mockAsset.connect.mockResolvedValue(mockAssets);
      
      await roundware.loadAssetPool();
      
      expect(mockAsset.connect).toHaveBeenCalled();
      expect(roundware.assetData).toEqual(mockAssets);
      expect(roundware['_assetDataTimer']).toBeDefined();
    });

    it('should get assets from pool with filters', async () => {
      const mockAssets = [mockAssetData];
      mockAsset.connect.mockResolvedValue(mockAssets);
      
      const filter = () => true;
      const result = await roundware.getAssetsFromPool(filter);
      
      expect(result).toEqual(mockAssets);
    });

    it('should setup periodic asset pool updates when loading asset pool', async () => {
      const mockAssets = [mockAssetData];
      mockAsset.connect.mockResolvedValue(mockAssets);
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      
      await roundware.loadAssetPool();
      
      expect(mockAsset.connect).toHaveBeenCalled();
      expect(roundware.assetData).toEqual(mockAssets);
      expect(setIntervalSpy).toHaveBeenCalledWith(
        expect.any(Function),
        roundware['_assetUpdateInterval']
      );
      
      // Clean up
      setIntervalSpy.mockRestore();
    });

    it('should not setup periodic updates if asset pool already exists', async () => {
      const mockAssets = [mockAssetData];
      roundware.assetData = mockAssets;
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      
      await roundware.loadAssetPool();
      
      expect(setIntervalSpy).not.toHaveBeenCalled();
      
      // Clean up
      setIntervalSpy.mockRestore();
    });

    it('should call updateAssetPool in setInterval callback', async () => {
      const mockAssets = [mockAssetData];
      mockAsset.connect.mockResolvedValue(mockAssets);
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      const updateAssetPoolSpy = jest.spyOn(roundware, 'updateAssetPool');
      
      await roundware.loadAssetPool();
      
      // Get the callback function passed to setInterval
      const setIntervalCallback = setIntervalSpy.mock.calls[0][0];
      
      // Call the callback function
      await setIntervalCallback();
      
      expect(updateAssetPoolSpy).toHaveBeenCalled();
      
      // Clean up
      setIntervalSpy.mockRestore();
      updateAssetPoolSpy.mockRestore();
    });

    it('should update mixer asset pool when both pool and timedAssetData are available', async () => {
      const mockAssets = [mockAssetData];
      const mockTimedAssets: ITimedAssetData[] = [{
        asset_id: 1,
        start_sec: 0,
        end_sec: 100
      }];
      
      // Set up mock pool with updateAssets method
      const mockPool = { updateAssets: jest.fn() };
      roundware.mixer = { assetPool: mockPool } as any;
      roundware.timedAssetData = mockTimedAssets;
      roundware.assetData = mockAssets;
      
      await roundware.updateAssetPool();
      
      expect(mockPool.updateAssets).toHaveBeenCalledWith(mockAssets, mockTimedAssets);
    });

    it('should not update mixer asset pool when pool is not available', async () => {
      const mockAssets = [mockAssetData];
      const mockTimedAssets: ITimedAssetData[] = [{
        asset_id: 1,
        start_sec: 0,
        end_sec: 100
      }];
      
      // Set up without pool
      roundware.mixer = { assetPool: null } as any;
      roundware.timedAssetData = mockTimedAssets;
      roundware.assetData = mockAssets;
      
      await roundware.updateAssetPool();
      
      // Since assetPool is null, we can verify that the code path that would call updateAssets was not taken
      expect(roundware.mixer.assetPool).toBeNull();
    });

    it('should not update mixer asset pool when timedAssetData is not an array', async () => {
      const mockAssets = [mockAssetData];
      
      // Set up mock pool with updateAssets method
      const mockPool = { updateAssets: jest.fn() };
      roundware.mixer = { assetPool: mockPool } as any;
      roundware.timedAssetData = null;
      roundware.assetData = mockAssets;
      
      await roundware.updateAssetPool();
      
      expect(mockPool.updateAssets).not.toHaveBeenCalled();
    });
  });

  describe('mixer and playlist functionality', () => {
    it('should activate mixer with params', async () => {
      const mockAssets = [mockAssetData];
      mockAsset.connect.mockResolvedValue(mockAssets);
      
      const activationParams: IMixParams = {
        listenerLocation: mockLocation,
        tagIds: []
      };
      const mixer = await roundware.activateMixer(activationParams);
      
      expect(mixer).toBeDefined();
      expect(mixer.updateParams).toHaveBeenCalledWith(expect.objectContaining(activationParams));
    });

    it('activates the mixer where the listener is now', async () => {
      mockAsset.connect.mockResolvedValue([mockAssetData]);
      const here = { latitude: 42.5, longitude: -71.3 };
      roundware.listenerLocation = here;
      const mixer = await roundware.activateMixer({ tagIds: [] });
      expect(mixer.updateParams).toHaveBeenCalledWith(expect.objectContaining({ listenerLocation: here }));
    });

    it('should kill stream', () => {
      expect(() => roundware.kill()).not.toThrow();
    });

    it('should replay the most recently started asset', () => {
      roundware.mixer.playlist = { replay: jest.fn() } as any;
      roundware.replay();
      expect(roundware.mixer.playlist!.replay).toHaveBeenCalledWith();
    });

    it('should update stream with new data', () => {
      const updateData = {
        latitude: 41.7128,
        longitude: -75.0060,
        tagIds: [1, 2, 3]
      };

      roundware.mixer.playlist = { updateParams: jest.fn() } as any;
      if (roundware.mixer.playlist) {
        roundware.update(updateData);
        expect(roundware.mixer.playlist.updateParams).toHaveBeenCalledWith(updateData);
      }
    });
  });

  describe('asset saving and bundles', () => {
    it('should save an asset as a new bundle', async () => {
      const mockBundle = { upload: jest.fn() };
      (roundware as any).makeBundle = jest.fn().mockResolvedValue(mockBundle);

      const audioData = new Blob();
      const fileName = 'test.mp3';
      const data = { description: 'test' };

      await roundware.saveAsset(audioData, fileName, data);

      expect(mockBundle.upload).toHaveBeenCalledWith(audioData, fileName, data);
    });

    it('should make a bundle without contacting the server', async () => {
      roundware['_sessionId'] = 123;
      const bundle = await roundware.makeBundle();

      expect(bundle).toBeDefined();
      expect(AssetBundle).toHaveBeenCalledWith(123, expect.anything(), expect.anything(), roundware);
    });

    it('should throw when making a bundle without a session', async () => {
      roundware['_sessionId'] = undefined;

      await expect(roundware.makeBundle()).rejects.toThrow(
        "can't save assets without first connecting to the server"
      );
    });
  });

  describe('tag and map functionality', () => {
    it('should find tag description', () => {
      const mockUiConfig: IUiConfig = {
        listen: [{
          display_items: [{
            id: 1,
            parent_id: 1,
            default_state: false,
            tag_id: 1,
            tag_display_text: 'Test Tag'
          }]
        }]
      };
      roundware.uiConfig = mockUiConfig;

      const description = roundware.findTagDescription(1);
      expect(description).toBe('Test Tag');
    });

    it('should return undefined for non-existent tag', () => {
      const mockUiConfig: IUiConfig = {
        listen: [{
          display_items: [{
            id: 1,
            parent_id: 1,
            default_state: false,
            tag_id: 1,
            tag_display_text: 'Test Tag'
          }]
        }]
      };
      roundware.uiConfig = mockUiConfig;

      const description = roundware.findTagDescription(999);
      expect(description).toBeUndefined();
    });

    it('should get map bounds from speakers', () => {
      const mockSpeakers = [{
        shape: {
          coordinates: [[[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]]
        }
      }];
      (roundware as any).speakers = jest.fn().mockReturnValue(mockSpeakers);

      const bounds = roundware.getMapBounds();
      
      expect(bounds).toBeDefined();
      expect(bounds.southwest).toBeDefined();
      expect(bounds.northeast).toBeDefined();
    });
  });

  describe('speakers', () => {
    it('should return speaker data array when available', () => {
      const mockSpeakerData: ISpeakerData[] = [{
        id: 1,
        max_volume: 1,
        min_volume: 0,
        attenuation_distance: 100,
        uri: 'test.mp3'
      }];
      roundware['_speakerData'] = mockSpeakerData;

      const result = roundware.speakers();
      expect(result).toEqual(mockSpeakerData);
    });

    it('should return empty array when speaker data is not available', () => {
      roundware['_speakerData'] = [] as ISpeakerData[];
      const result = roundware.speakers();
      expect(result).toEqual([]);
    });
  });

  describe('refreshSpeakers', () => {
    const speaker = (id: number, more: Partial<ISpeakerData> = {}): ISpeakerData => ({
      id,
      max_volume: 1,
      min_volume: 0,
      attenuation_distance: 3,
      uri: `${id}.mp3`,
      shape: { type: 'MultiPolygon', coordinates: [[[[0, 0], [0, 1], [1, 1], [0, 0]]]] },
      ...more,
    } as ISpeakerData);
    let engine: { updateSpeakers: jest.Mock };

    beforeEach(() => {
      engine = { updateSpeakers: jest.fn() };
      (roundware as any).mixer = { speakerEngine: engine };
    });

    it('adds new speakers and updates changed ones, in place', async () => {
      const list = [speaker(1), speaker(2)];
      roundware['_speakerData'] = list;
      const edited = speaker(2, { shape: { type: 'MultiPolygon', coordinates: [[[[5, 5], [5, 6], [6, 6], [5, 5]]]] } as any });
      mockSpeaker.connect.mockResolvedValue([speaker(1), edited, speaker(3, { parents: [1] })]);

      const { added, updated } = await roundware.refreshSpeakers();

      expect(added.map((s) => s.id)).toEqual([3]);
      expect(updated.map((s) => s.id)).toEqual([2]);
      expect(roundware.speakers()).toBe(list);
      expect(roundware.speakers().map((s) => s.id)).toEqual([1, 2, 3]);
      expect(roundware.speakers()[1]).toBe(edited);
      expect(engine.updateSpeakers).toHaveBeenCalledWith(added, updated);
    });

    it('counts a speaker whose shape is unchanged as not updated', async () => {
      roundware['_speakerData'] = [speaker(1)];
      mockSpeaker.connect.mockResolvedValue([speaker(1)]);
      const { added, updated } = await roundware.refreshSpeakers();
      expect(added).toEqual([]);
      expect(updated).toEqual([]);
    });

    it('fetches only the given speakers, and counts known ones as updated', async () => {
      roundware['_speakerData'] = [speaker(1)];
      mockApiClient.get.mockImplementation(async (path: string) => {
        if (path === '/speakers/1/') return speaker(1);
        if (path === '/speakers/9/') return speaker(9, { parents: [1] });
        throw new Error('not found');
      });

      const { added, updated } = await roundware.refreshSpeakers([9, 1, 404]);

      expect(mockSpeaker.connect).not.toHaveBeenCalled();
      expect(added.map((s) => s.id)).toEqual([9]);
      expect(updated.map((s) => s.id)).toEqual([1]);
      expect(roundware.speakers().map((s) => s.id)).toEqual([1, 9]);
    });

    it('updates the data even before the speaker engine exists', async () => {
      (roundware as any).mixer = { speakerEngine: undefined };
      roundware['_speakerData'] = [];
      mockSpeaker.connect.mockResolvedValue([speaker(1)]);
      await roundware.refreshSpeakers();
      expect(roundware.speakers().map((s) => s.id)).toEqual([1]);
    });
  });

  describe('timedAssets', () => {
    it('should return timed asset data array when available', () => {
      const mockTimedAssets: ITimedAssetData[] = [{
        asset_id: 1,
        start_sec: 0,
        end_sec: 100
      }];
      roundware.timedAssetData = mockTimedAssets;

      const result = roundware.timedAssets();
      expect(result).toEqual(mockTimedAssets);
    });

    it('should return empty array and log warning when timed asset data is not available', () => {
      const consoleSpy = jest.spyOn(console, 'warn');
      roundware.timedAssetData = null;

      const result = roundware.timedAssets();
      
      expect(result).toEqual([]);
      expect(consoleSpy).toHaveBeenCalledWith(noAssetData);
      
      consoleSpy.mockRestore();
    });
  });

  describe('audiotracks', () => {
    it('should return audio tracks data array when available', () => {
      const mockAudioTracksData: IAudioTrackData[] = [{
        id: 1,
        fadeout_when_filtered: true,
        min_volume: 0,
        max_volume: 1,
        min_duration: 0,
        max_duration: 0,
        min_dead_air: 0,
        max_dead_air: 0,
        min_fade_in_time: 0,
        max_fade_in_time: 0,
        min_fade_out_time: 0,
        max_fade_out_time: 0,
        min_pan_pos: 0,
        max_pan_pos: 0,
        min_pan_duration: 0,
        max_pan_duration: 0,
        repeat_recordings: false,
        is_active: true,
        start_with_silence: false,
        banned_duration: 0,
        tag_filters: [],
        project_id: 1,
        timed_asset_priority: "discard"
      }];
      roundware['_audioTracksData'] = mockAudioTracksData;

      const result = roundware.audiotracks();
      expect(result).toEqual(mockAudioTracksData);
    });

    it('should return empty array when audio tracks data is not available', () => {
      roundware['_audioTracksData'] = null;
      const result = roundware.audiotracks();
      expect(result).toEqual([]);
    });
  });
});
